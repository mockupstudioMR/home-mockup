<?php declare(strict_types=1);

namespace MockUpStudio\Planner\Service;

use Shopware\Core\Content\Product\Aggregate\ProductVisibility\ProductVisibilityDefinition;
use Shopware\Core\Content\Product\SalesChannel\ProductAvailableFilter;
use Shopware\Core\Content\Product\SalesChannel\SalesChannelProductEntity;
use Shopware\Core\Framework\DataAbstractionLayer\Search\Criteria;
use Shopware\Core\Framework\DataAbstractionLayer\Search\Sorting\FieldSorting;
use Shopware\Core\System\SalesChannel\Entity\SalesChannelRepository;
use Shopware\Core\System\SalesChannel\SalesChannelContext;

/** Public catalogue facts only, exactly what a visitor of this sales channel sees. */
class ProductFeed
{
    private const PAGE = 100;

    public function __construct(private readonly SalesChannelRepository $products)
    {
    }

    /** @return array{products: list<array<string, mixed>>, next: int|null} */
    public function page(int $page, SalesChannelContext $context, callable $url): array
    {
        $criteria = (new Criteria())
            ->setLimit(self::PAGE)
            ->setOffset(($page - 1) * self::PAGE)
            ->addFilter(new ProductAvailableFilter($context->getSalesChannelId(), ProductVisibilityDefinition::VISIBILITY_ALL))
            ->addSorting(new FieldSorting('autoIncrement'))
            ->addAssociations(['media.media', 'cover.media', 'categories']);
        $found = $this->products->search($criteria, $context);

        $seen = [];
        $out = [];
        foreach ($found->getEntities() as $product) {
            // a product with children can't be bought itself: its variants are in the list on their own, one is enough
            if (!$product instanceof SalesChannelProductEntity || ($product->getChildCount() ?? 0) > 0) {
                continue;
            }
            $family = $product->getParentId() ?? $product->getId();
            if (isset($seen[$family])) {
                continue;
            }
            $seen[$family] = true;
            $out[] = $this->row($product, $family, $context, $url);
        }

        return ['products' => $out, 'next' => $found->count() === self::PAGE ? $page + 1 : null];
    }

    /** @return array<string, mixed> */
    private function row(SalesChannelProductEntity $p, string $family, SalesChannelContext $context, callable $url): array
    {
        $images = [];
        if ($cover = $p->getCover()?->getMedia()) {
            $images[] = $cover->getUrl();
        }
        foreach ($p->getMedia() ?? [] as $m) {
            if ($m->getMedia()) {
                $images[] = $m->getMedia()->getUrl();
            }
        }
        // Shopware keeps sizes in millimetres
        $cm = static fn (?float $mm): ?float => $mm !== null && $mm > 0 ? round($mm / 10, 1) : null;
        $categories = [];
        foreach ($p->getCategories() ?? [] as $c) {
            $categories[] = (string) $c->getTranslation('name');
        }

        return [
            'id' => $family,
            'cart_id' => $p->getId(),
            'name' => (string) $p->getTranslation('name'),
            'category' => implode(' ', $categories),
            'description' => strip_tags((string) $p->getTranslation('description')),
            'url' => $url($p->getId()),
            'price' => $p->getCalculatedPrice()->getUnitPrice(),
            'currency' => $context->getCurrency()->getIsoCode(),
            'images' => \array_slice(array_values(array_unique($images)), 0, 4),
            'size_cm' => ['w' => $cm($p->getWidth()), 'd' => $cm($p->getLength()), 'h' => $cm($p->getHeight())],
            'in_stock' => $p->getAvailable() !== false,
        ];
    }
}
