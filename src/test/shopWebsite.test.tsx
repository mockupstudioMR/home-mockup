import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { isProductUrl, productUrls, siteUrl } from "../../supabase/functions/_shared/shopUrls";

const invoke = vi.fn(async (fn: string, opts: { body: Record<string, unknown> }) => {
  if (fn === "map-shop-experience")
    return {
      data: {
        experience: { site: "https://shop.example", productPages: 214, categories: [{ name: "Sofas", count: 40 }], rooms: [{ name: "Living room", count: 120 }, { name: "Bedroom", count: 50 }], activities: ["Relaxing", "Sleeping", "Dining"], styles: ["Japandi", "Scandinavian"], summary: "Your customers could furnish whole living rooms." },
        brand: { url: "https://shop.example", brandName: "Shop", styleName: "Warm Japandi", palette: ["#aa8866"] },
        products: Array.from({ length: 5 }, (_, i) => ({ url: `https://shop.example/products/p${i}`, image: `https://shop.example/p${i}.jpg`, name: `Piece ${i}`, category: "sofa", room: "Living room" })),
      },
      error: null,
    };
  if (fn === "generate-retailer-scenes") {
    expect(opts.body.showroom).toBe(true);
    expect((opts.body.images as string[]).length).toBe(5);
    return { data: { scenes: [{ room: "showroom", isCombination: true, productNames: [], imageUrl: "https://x/showroom.jpg" }] }, error: null };
  }
  return { data: null, error: new Error("unexpected") };
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: (...a: unknown[]) => invoke(...(a as [string, { body: Record<string, unknown> }])) } } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u1" }, loading: false }) }));
vi.mock("@/lib/analytics", () => ({ trackEvent: () => undefined }));
vi.mock("@/components/b2b/RetailerPostsPanel", () => ({ default: () => null }));

const { default: RetailerStyleFlow } = await import("@/components/b2b/RetailerStyleFlow");

describe("retailer flow · What's your shop's website?", () => {
  it("comes before 'Where do you sell?', maps the shop and shows its 5 products in a showroom", async () => {
    render(<RetailerStyleFlow onBack={() => undefined} />);
    fireEvent.click(screen.getByText("Full home"));
    expect(screen.getByText("What's your shop's website?")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Your shop's website"), { target: { value: "shop.example" } });
    fireEvent.click(screen.getByRole("button", { name: /Analyze/ }));
    expect(await screen.findByText("Your experience looks like this")).toBeInTheDocument();
    expect(screen.getByText("214")).toBeInTheDocument();
    expect(screen.getByText("Living room · 120")).toBeInTheDocument();
    expect(screen.getByText("Japandi")).toBeInTheDocument();
    expect(screen.getAllByRole("link")).toHaveLength(5);
    await waitFor(() => expect(screen.getByAltText(/Showroom with Piece 0/)).toHaveAttribute("src", "https://x/showroom.jpg"));
    fireEvent.click(screen.getByRole("button", { name: /Continue/ }));
    expect(screen.getByText("Where do you sell?")).toBeInTheDocument();
    // the 5 products are the assortment to analyse
    fireEvent.click(screen.getByText("Both"));
    expect(screen.getByText("5/5 photos added")).toBeInTheDocument();
  });

  it("can be skipped", () => {
    render(<RetailerStyleFlow onBack={() => undefined} />);
    fireEvent.click(screen.getByText("Full home"));
    fireEvent.click(screen.getByText("No website yet — skip"));
    expect(screen.getByText("Where do you sell?")).toBeInTheDocument();
  });
});

describe("shop product pages from the site's map", () => {
  it("keeps product pages of the shop itself, most product-like first, each once", () => {
    const site = "https://www.shop.example";
    const urls = [
      "https://shop.example/about", "https://shop.example/sofas", "https://shop.example/cart", "https://other.example/products/x",
      "https://shop.example/blog/how-to", "https://shop.example/oak-dining-table", "https://shop.example/products/velvet-sofa?variant=1",
      "https://shop.example/products/velvet-sofa", "https://shop.example/p/123456", "https://shop.example/logo.png",
    ];
    expect(productUrls(urls, site)).toEqual(["https://shop.example/p/123456", "https://shop.example/products/velvet-sofa", "https://shop.example/oak-dining-table"]);
    expect(isProductUrl("https://shop.example/", site)).toBe(false);
    expect(siteUrl("myshop.com")).toBe("https://myshop.com");
    expect(siteUrl("https://myshop.com/de/")).toBe("https://myshop.com/de");
    expect(siteUrl("not a site")).toBeNull();
  });
});
