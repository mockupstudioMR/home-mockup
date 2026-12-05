import "../_shared/language.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { isAdmin, requireUser } from "../_shared/auth.ts";
import { fetchWithTimeout } from "../_shared/http.ts";
import { MODELS, useModels } from "../_shared/aiModels.ts";
import { PRODUCT_FIELDS, firstJson, metadataOf, pageImages, productFacts } from "../_shared/productFields.ts";
import { rehostImage } from "../_shared/safeImage.ts";

// which model does this function's work (see _shared/aiModels.ts)
useModels({ "google/gemini-2.5-flash": MODELS.text });

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

interface ScrapeRequest {
  shopUrl: string;
  userId: string;
  shopRef?: string;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  const caller = await requireUser(req, corsHeaders);
  if (caller instanceof Response) return caller;

  try {
    const FIRECRAWL_API_KEY = Deno.env.get("FIRECRAWL_API_KEY");
    const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY");
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL");
    const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

    if (!FIRECRAWL_API_KEY) {
      throw new Error("FIRECRAWL_API_KEY is not configured");
    }

    if (!LOVABLE_API_KEY) {
      throw new Error("LOVABLE_API_KEY is not configured");
    }

    if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
      throw new Error("Supabase credentials not configured");
    }

    const { shopUrl, userId: requestedUserId, shopRef }: ScrapeRequest = await req.json();

    // Products are saved under this id with the service-role key, so only
    // admins may scrape on behalf of another shop.
    const callerId = caller.kind === "user" ? caller.userId : null;
    const userId = requestedUserId || callerId || "";
    if (requestedUserId && requestedUserId !== callerId && !(await isAdmin(caller))) {
      return new Response(
        JSON.stringify({ success: false, error: "You can only import products into your own shop." }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (!shopUrl || !userId) {
      return new Response(
        JSON.stringify({ success: false, error: "Shop URL and user ID are required" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Initialize Supabase client
    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

    // shopRef (a row in public.shops): an admin scraping a listed shop, or a user reading a
    // shop they added to their project in step 5.0. Such shops may have no account of their own.
    if (shopRef && !(await isAdmin(caller))) {
      const { data: allowed } = await supabase.rpc("can_read_shop", { _shop: shopRef, _user: callerId });
      if (allowed !== true) {
        return new Response(
          JSON.stringify({ success: false, error: "You can only read shops you added to your project." }),
          { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
    }

    console.log("Starting to scrape shop:", shopUrl);
    let runId: string | null = null;
    if (shopRef) {
      const { data: run } = await supabase
        .from("shop_scrape_runs")
        .insert({ shop_id: shopRef, started_by: callerId })
        .select("id")
        .single();
      runId = run?.id ?? null;
    }

    // Non-product path patterns to exclude
    const excludePatterns = [
      '/career', '/about', '/privacy', '/contact', '/b2b', '/affiliate',
      '/terms', '/imprint', '/faq', '/help', '/service', '/support',
      '/press', '/blog', '/magazine', '/looks', '/inspiration',
      '/account', '/login', '/register', '/cart', '/checkout', '/wishlist',
      '/search', '/filter', '/sort', '/category', '/collection',
      '/policy', '/shipping', '/returns', '/legal', '/cookie',
      '/sitemap', '/newsletter', '/subscribe', '/unsubscribe',
      '/product-care', '/care-guide', '/delivery', '/payment',
      '/gift', '/voucher', '/en/i/', '/en/p/product-care',
      '/brands/', '/campaign', '/new-products', '/sale', '/designservice'
    ];

    // Category page patterns (single-word paths that are likely categories, not products)
    const categoryPatterns = [
      '/sofas', '/chairs', '/tables', '/beds', '/storage', '/lighting',
      '/decor', '/rugs', '/outdoor', '/couchtische', '/sessel', '/stuhle',
      '/lampen', '/teppiche', '/kommoden', '/schranke', '/regale'
    ];

    // Step 1: Map the website to find all pages
    const mapResponse = await fetchWithTimeout("https://api.firecrawl.dev/v1/map", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${FIRECRAWL_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        url: shopUrl,
        limit: 300,
        includeSubdomains: false,
      }),
    });

    const mapData = await mapResponse.json();
    
    if (!mapResponse.ok) {
      console.error("Map failed:", mapData);
      throw new Error(mapData.error || "Failed to map website");
    }

    const allUrls = mapData.links || [];
    console.log(`Found ${allUrls.length} total URLs`);

    // Filter out non-product pages
    const productUrls = allUrls.filter((url: string) => {
      const urlLower = url.toLowerCase();
      
      // Skip excluded patterns
      if (excludePatterns.some(pattern => urlLower.includes(pattern))) {
        return false;
      }
      
      // Skip category pages (exact match at end of URL)
      const pathname = new URL(url).pathname;
      if (categoryPatterns.some(cat => pathname === cat || pathname === cat + '/')) {
        return false;
      }
      
      // Skip URLs ending with common non-product extensions
      if (urlLower.endsWith('.pdf') || urlLower.endsWith('.xml') || urlLower.endsWith('.txt')) {
        return false;
      }
      
      // Skip very short paths (usually category pages)
      if (pathname === '/' || pathname.split('/').filter(Boolean).length === 0) {
        return false;
      }
      
      // Prefer URLs with product IDs (numbers in the URL - common pattern)
      // This helps prioritize actual product pages
      return true;
    });

    // Sort to prioritize URLs with numbers (likely product IDs)
    const sortedUrls = productUrls.sort((a: string, b: string) => {
      const aHasNumber = /\d{4,}/.test(a);
      const bHasNumber = /\d{4,}/.test(b);
      if (aHasNumber && !bHasNumber) return -1;
      if (!aHasNumber && bHasNumber) return 1;
      return 0;
    });

    console.log(`Filtered to ${sortedUrls.length} potential product URLs`);

    if (sortedUrls.length === 0) {
      return new Response(
        JSON.stringify({ 
          success: false, 
          error: "No product pages found on this website. Try providing a direct link to a product category page.",
          products: [] 
        }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Step 2: Scrape product pages (limit to 40 for ~30 products)
    const urlsToScrape = sortedUrls.slice(0, 40);
    const scrapedProducts: any[] = [];

    // 8 pages at a time: one after another, 40 pages could run past the function's time limit
    const scrapeOne = async (url: string) => {
      try {
        const scrapeResponse = await fetchWithTimeout("https://api.firecrawl.dev/v1/scrape", {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${FIRECRAWL_API_KEY}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            url,
            formats: ["markdown"],
            onlyMainContent: true,
          }),
        });
        const scrapeData = await scrapeResponse.json();
        if (!scrapeResponse.ok) console.error("Firecrawl refused:", url, scrapeResponse.status, scrapeData?.error ?? "");
        if (scrapeResponse.ok && scrapeData.data?.markdown) {
          const metadata = scrapeData.data.metadata || {};
          scrapedProducts.push({ url, content: scrapeData.data.markdown, metadata, images: pageImages(scrapeData.data.markdown, metadata) });
        }
      } catch (err) {
        console.error("Failed to scrape:", url, err);
      }
    };
    for (let i = 0; i < urlsToScrape.length; i += 8) await Promise.all(urlsToScrape.slice(i, i + 8).map(scrapeOne));

    console.log(`Successfully scraped ${scrapedProducts.length} pages`);

    if (scrapedProducts.length === 0) {
      return new Response(
        JSON.stringify({ 
          success: false, 
          error: "Could not extract product data from the website",
          products: [] 
        }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Step 3: Use AI to extract structured product data
    const productsToExtract = scrapedProducts.map(p => 
      `URL: ${p.url}\nTitle: ${p.metadata.title || 'Unknown'}\nImages on the page: ${p.images.join(" ") || "none"}\nContent:\n${p.content.substring(0, 6000)}`
    ).join("\n\n---\n\n");

    // Fetch scrape prompt template from DB
    let scrapePromptTemplate = "";
    {
      const { data: tpl } = await supabase
        .from("prompt_templates")
        .select("template")
        .eq("template_key", "scrape_shop_extract")
        .maybeSingle();
      if (tpl?.template) {
        // the walls need the new fields whatever the template says: asked for after it
        scrapePromptTemplate = `${tpl.template.replace(/\{\{scraped_content\}\}/g, productsToExtract)}\n\n${PRODUCT_FIELDS}\nPut them on each product object under exactly these names.`;
        console.log("Using DB template for scrape_shop_extract");
      }
    }

    const scrapePrompt = scrapePromptTemplate || `Extract product information from these scraped furniture/home decor pages. For each product found, extract:
- name: Product name
- description: Brief description (max 200 chars)
- category: One of: sofa, chair, table, bed, storage, lighting, decor, rug, outdoor, other
- style: One of: modern-minimal, bohemian-eclectic, glam-luxe, rustic-nature, mediterranean, classic-historical, or null if unclear
- price: Number only (no currency symbol), or null if not found
- source_url: The URL where this product was found
- image_url: Product image URL if found, or null
- ai_style_tags: Array of 3-5 style tags describing the aesthetic (e.g., ["minimalist", "scandinavian", "warm tones", "natural materials", "clean lines"])
- ai_image_description: A detailed visual description of the product for accessibility and AI matching (max 150 chars)

Return as JSON array:
{
  "products": [
    {
      "name": "Product Name",
      "description": "Brief description",
      "category": "category",
      "style": "style or null",
      "price": 123.45 or null,
      "source_url": "https://...",
      "image_url": "https://... or null",
      "ai_style_tags": ["tag1", "tag2", "tag3"],
      "ai_image_description": "Visual description of the product",
      "kind": "3-seat sofa",
      "size_cm": { "w": 220, "d": 95, "h": 82 },
      "materials": ["linen", "oak"],
      "colour": { "name": "Sage", "hex": "#9BAA8F" },
      "image_urls": ["https://...", "https://..."],
      "currency": "EUR"
    }
  ]
}

${PRODUCT_FIELDS}

Scraped pages:
${productsToExtract}`;

    const aiResponse = await fetchWithTimeout("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${LOVABLE_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "google/gemini-2.5-flash",
        messages: [
          {
            role: "user",
            content: scrapePrompt,
          },
        ],
      }),
    });

    if (!aiResponse.ok) {
      console.error("AI extraction failed:", aiResponse.status);
      throw new Error("Failed to extract product data");
    }

    const aiData = await aiResponse.json();
    const aiContent = aiData.choices?.[0]?.message?.content || "";
    
    console.log("AI extraction complete");

    // Parse the AI response
    const extracted = firstJson(aiContent);
    if (!extracted) {
      throw new Error("Failed to parse AI response");
    }
    type Extracted = { [k: string]: unknown; name?: string; category?: string; description?: string; style?: string; price?: number; source_url?: string; ai_style_tags?: string[]; ai_image_description?: string };
    const extractedProducts: Extracted[] = Array.isArray(extracted.products) ? extracted.products : [];

    console.log(`Extracted ${extractedProducts.length} products`);

    // Step 4: Save products to database, re-hosting images to storage
    const savedProducts: any[] = [];
    
    const saveOne = async (product: Extracted) => {
      if (!product.name || !product.category) return;

      const facts = productFacts(product);
      // every product photo (up to 4), re-hosted to our storage bucket; a photo that can't be copied keeps its link
      const imageUrls = (await Promise.all(facts.image_urls.map((url) => rehostImage(supabase.storage.from("product-images"), userId, url)))).filter((u): u is string => !!u);

      const fields = {
        shop_id: userId,
        ...(shopRef ? { shop_ref: shopRef } : {}),
        name: product.name,
        description: product.description || null,
        type: product.category,
        style: product.style || null,
        price: product.price || null,
        ...(facts.currency ? { currency: facts.currency } : {}),
        source_url: product.source_url || null,
        image_urls: imageUrls,
        is_active: true,
        ai_style_tags: product.ai_style_tags || [],
        ai_image_description: product.ai_image_description || null,
      };
      // read again: the same product page updates its row instead of adding a copy
      const { data: existing } = product.source_url && pageUrls.has(product.source_url)
        ? await supabase.from("shop_products").select("id, metadata, image_urls").eq("shop_id", userId).eq("source_url", product.source_url).or("is_active.eq.true,shop_ref.not.is.null").limit(1).maybeSingle()
        : { data: null };
      const row = { ...fields, image_urls: imageUrls.length ? imageUrls : existing?.image_urls ?? [], metadata: metadataOf(facts, existing?.metadata) };
      const { data, error } = existing
        ? await supabase.from("shop_products").update(row).eq("id", existing.id).select().single()
        : await supabase.from("shop_products").insert(row).select().single();

      if (!error && data) {
        savedProducts.push(data);
      } else {
        console.error("Failed to save product:", error);
      }
    };
    // one product per product page: several products the AI gave the same page (variants, a category page) would
    // overwrite each other's row; only a page that was read counts as a product's own page
    const pageUrls = new Set(scrapedProducts.map((p) => p.url as string));
    const seenPages = new Set<string>();
    const unique = extractedProducts.filter((p) => {
      const u = typeof p.source_url === "string" ? p.source_url : "";
      if (!u || !pageUrls.has(u)) return true;
      if (seenPages.has(u)) return false;
      seenPages.add(u);
      return true;
    });
    // 6 products at a time (each re-hosts up to 4 photos)
    for (let i = 0; i < unique.length; i += 6) await Promise.all(unique.slice(i, i + 6).map(saveOne));

    console.log(`Saved ${savedProducts.length} products to database`);
    if (shopRef) {
      const { count } = await supabase.from("shop_products").select("id", { count: "exact", head: true }).eq("shop_ref", shopRef);
      await supabase
        .from("shops")
        .update({ product_count: count ?? savedProducts.length, last_scraped_at: new Date().toISOString(),
                  status: savedProducts.length ? undefined : "unreadable" })
        .eq("id", shopRef);
      if (runId) {
        await supabase
          .from("shop_scrape_runs")
          .update({ status: "done", finished_at: new Date().toISOString(), products_found: savedProducts.length })
          .eq("id", runId);
      }
    }

    return new Response(
      JSON.stringify({
        success: true,
        message: `Successfully imported ${savedProducts.length} products`,
        products: savedProducts,
        totalFound: productUrls.length,
        scraped: scrapedProducts.length,
        extracted: extractedProducts.length,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (error) {
    console.error("Scrape shop error:", error);
    return new Response(
      JSON.stringify({
        success: false,
        error: error instanceof Error ? error.message : "Failed to scrape shop",
        products: [],
      }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
