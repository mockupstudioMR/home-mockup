<?php declare(strict_types=1);

namespace MockUpStudio\Planner\Controller;

use MockUpStudio\Planner\Service\ProductFeed;
use Shopware\Core\Checkout\Cart\Cart;
use Shopware\Core\Checkout\Cart\LineItem\LineItem;
use Shopware\Core\Checkout\Cart\LineItemFactoryRegistry;
use Shopware\Core\Checkout\Cart\SalesChannel\CartService;
use Shopware\Core\Framework\Uuid\Uuid;
use Shopware\Core\System\SalesChannel\SalesChannelContext;
use Shopware\Core\System\SystemConfig\SystemConfigService;
use Shopware\Storefront\Controller\StorefrontController;
use Shopware\Storefront\Page\GenericPageLoaderInterface;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Routing\Generator\UrlGeneratorInterface;

#[Route(defaults: ['_routeScope' => ['storefront']])]
class PlannerController extends StorefrontController
{
    public function __construct(
        private readonly ProductFeed $feed,
        private readonly CartService $carts,
        private readonly LineItemFactoryRegistry $lineItems,
        private readonly SystemConfigService $config,
        private readonly GenericPageLoaderInterface $pages,
    ) {
    }

    #[Route(path: '/mockup-studio', name: 'frontend.mockup-studio.planner', methods: ['GET'])]
    public function planner(Request $request, SalesChannelContext $context): Response
    {
        $key = $this->key($context);
        if ($key === '') {
            throw $this->createNotFoundException();
        }

        return $this->renderStorefront('@MockUpStudioPlanner/storefront/page/mockup-studio/index.html.twig', ['page' => $this->pages->load($request, $context), 'mockupKey' => $key]);
    }

    #[Route(path: '/mockup-studio/feed', name: 'frontend.mockup-studio.feed', methods: ['GET'], defaults: ['_httpCache' => false])]
    public function feed(Request $request, SalesChannelContext $context): JsonResponse
    {
        $key = $this->key($context);
        if ($key === '') {
            return new JsonResponse(['error' => 'The room planner is not set up.'], 404);
        }
        $url = fn (string $id): string => $this->generateUrl('frontend.detail.page', ['productId' => $id], UrlGeneratorInterface::ABSOLUTE_URL);

        return new JsonResponse(['format' => 'mockup-feed/1', 'key' => $key, 'plugin' => '1.0.0'] + $this->feed->page(max(1, $request->query->getInt('page', 1)), $context, $url));
    }

    #[Route(path: '/mockup-studio/cart', name: 'frontend.mockup-studio.cart', methods: ['POST'], defaults: ['XmlHttpRequest' => true])]
    public function addToCart(Request $request, Cart $cart, SalesChannelContext $context): JsonResponse
    {
        // only a script of this shop's own page can send JSON here (another site's form can't)
        if ($request->getContentTypeFormat() !== 'json') {
            return new JsonResponse(['ok' => false, 'error' => 'JSON expected.'], 400);
        }
        $data = json_decode($request->getContent(), true);
        $items = \is_array($data['items'] ?? null) ? \array_slice($data['items'], 0, 100) : [];
        $new = [];
        foreach ($items as $i) {
            $id = \is_string($i['cartId'] ?? null) ? $i['cartId'] : '';
            if (!Uuid::isValid($id)) {
                return new JsonResponse(['ok' => false, 'error' => 'One piece could not be found.'], 400);
            }
            $new[] = $this->lineItems->create(['type' => LineItem::PRODUCT_LINE_ITEM_TYPE, 'id' => $id, 'referencedId' => $id, 'quantity' => min(99, max(1, (int) ($i['quantity'] ?? 1))), 'stackable' => true, 'removable' => true], $context);
        }
        if ($new === []) {
            return new JsonResponse(['ok' => false, 'error' => 'Nothing to add.'], 400);
        }
        $cart = $this->carts->add($cart, $new, $context);
        // what the shop took out again (sold out, not available any more)
        $missing = array_filter($new, static fn (LineItem $l): bool => !$cart->has($l->getId()));
        if ($missing !== []) {
            return new JsonResponse(['ok' => false, 'error' => \count($missing) === \count($new) ? 'These pieces are not available right now.' : 'The rest is in your cart. ' . \count($missing) . ' not available right now.']);
        }

        return new JsonResponse(['ok' => true]);
    }

    private function key(SalesChannelContext $context): string
    {
        $key = strtolower(trim($this->config->getString('MockUpStudioPlanner.config.key', $context->getSalesChannelId())));

        return preg_match('/^ms_[0-9a-f]{32}$/', $key) === 1 ? $key : '';
    }
}
