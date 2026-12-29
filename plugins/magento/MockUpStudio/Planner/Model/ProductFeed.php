<?php
declare(strict_types=1);

namespace MockUpStudio\Planner\Model;

use Magento\Catalog\Helper\Data as TaxHelper;
use Magento\Catalog\Model\Product;
use Magento\Catalog\Model\Product\Attribute\Source\Status;
use Magento\Catalog\Model\Product\Visibility;
use Magento\Catalog\Model\ResourceModel\Product\Attribute\CollectionFactory as AttributeCollectionFactory;
use Magento\Catalog\Model\ResourceModel\Product\CollectionFactory;
use Magento\Catalog\Model\ResourceModel\Category\CollectionFactory as CategoryCollectionFactory;
use Magento\ConfigurableProduct\Model\Product\Type\Configurable;
use Magento\Framework\App\Config\ScopeConfigInterface;
use Magento\Store\Model\ScopeInterface;
use Magento\Store\Model\StoreManagerInterface;

/** Public catalogue facts only, exactly what a visitor of this store view sees. */
class ProductFeed
{
    private const PAGE = 100;
    /** Size fields some shipping modules add; Magento itself has none. */
    private const SIZES = ['w' => 'ts_dimensions_width', 'd' => 'ts_dimensions_length', 'h' => 'ts_dimensions_height'];

    public function __construct(
        private readonly CollectionFactory $products,
        private readonly CategoryCollectionFactory $categories,
        private readonly AttributeCollectionFactory $attributes,
        private readonly Visibility $visibility,
        private readonly StoreManagerInterface $stores,
        private readonly ScopeConfigInterface $config,
        private readonly TaxHelper $tax,
    ) {
    }

    /** @return array{products: list<array<string, mixed>>, next: int|null} */
    public function page(int $page): array
    {
        $store = $this->stores->getStore();
        $facts = $this->facts();
        $found = $this->products->create()
            ->setStoreId((int) $store->getId())
            ->addStoreFilter($store)
            ->addAttributeToSelect(array_merge(['name', 'description', 'short_description', 'image', 'tax_class_id'], array_keys($facts)))
            ->addAttributeToFilter('status', Status::STATUS_ENABLED)
            ->addAttributeToFilter('type_id', ['in' => ['simple', Configurable::TYPE_CODE]])
            ->setVisibility($this->visibility->getVisibleInCatalogIds())
            ->addFinalPrice()
            ->addUrlRewrite()
            ->addMediaGalleryData()
            ->setOrder('entity_id', 'ASC')
            ->setPageSize(self::PAGE)
            ->setCurPage($page);

        $names = $this->categoryNames();
        $rows = [];
        foreach ($found as $product) {
            if ($row = $this->row($product, $names, $facts)) {
                $rows[] = $row;
            }
        }

        return ['products' => $rows, 'next' => $page < $found->getLastPageNumber() ? $page + 1 : null];
    }

    /** What goes in the cart: the product, or for one with options its first variant that can be bought. */
    private function buyable(Product $product): ?Product
    {
        if ($product->getTypeId() !== Configurable::TYPE_CODE) {
            // a product with a required option can't be added without asking the customer
            return $product->getRequiredOptions() ? null : $product;
        }
        $first = null;
        foreach ($product->getTypeInstance()->getUsedProducts($product) as $child) {
            if ((int) $child->getStatus() !== Status::STATUS_ENABLED) {
                continue;
            }
            if ($child->isSaleable()) {
                return $child;
            }
            $first ??= $child;
        }

        return $first;
    }

    /**
     * @param array<int, string> $names
     * @param array<string, \Magento\Catalog\Model\ResourceModel\Eav\Attribute> $facts
     * @return array<string, mixed>|null
     */
    private function row(Product $product, array $names, array $facts): ?array
    {
        $buy = $this->buyable($product);
        if ($buy === null) {
            return null;
        }
        $images = [];
        foreach ($product->getMediaGalleryImages() ?: [] as $image) {
            $images[] = (string) $image->getUrl();
        }
        // Magento's size fields are in inches or centimetres, following the store's weight unit
        $factor = $this->config->getValue('general/locale/weight_unit', ScopeInterface::SCOPE_STORE) === 'lbs' ? 2.54 : 1.0;
        $cm = static function (string $code) use ($buy, $product, $factor): ?float {
            $v = (float) ($buy->getData($code) ?: $product->getData($code));

            return $v > 0 ? round($v * $factor, 1) : null;
        };
        // what the product page lists ("Width: 220 cm"): MockUp Studio reads a size written there with its unit
        $listed = '';
        foreach ($facts as $code => $attribute) {
            $value = $attribute->getIsVisibleOnFront() ? $attribute->getFrontend()->getValue($product) : null;
            if (is_scalar($value) && (string) $value !== '') {
                $listed .= ' ' . $attribute->getStoreLabel() . ': ' . $value . '.';
            }
        }
        $category = implode(' ', array_filter(array_map(static fn ($id): string => $names[(int) $id] ?? '', $product->getCategoryIds())));

        return [
            'id' => (string) $product->getId(),
            'cart_id' => (string) $buy->getId(),
            'name' => (string) $product->getName(),
            'category' => $category,
            'description' => strip_tags($product->getData('short_description') . ' ' . $product->getData('description') . $listed),
            'url' => (string) $product->getProductUrl(),
            'price' => round((float) $this->tax->getTaxPrice($buy, (float) $buy->getFinalPrice(), true), 2),
            'currency' => (string) $this->stores->getStore()->getCurrentCurrencyCode(),
            'images' => array_slice($images, 0, 4),
            'size_cm' => array_map($cm, self::SIZES),
            'in_stock' => (bool) $buy->isSaleable(),
        ];
    }

    /**
     * The attributes worth reading, by code: size fields and whatever the product page lists. Only ones this shop has:
     * asking Magento for an unknown attribute is an error.
     *
     * @return array<string, \Magento\Catalog\Model\ResourceModel\Eav\Attribute>
     */
    private function facts(): array
    {
        $out = [];
        $found = $this->attributes->create()->addFieldToFilter(
            ['main_table.attribute_code', 'additional_table.is_visible_on_front'],
            [['in' => array_values(self::SIZES)], ['eq' => 1]]
        );
        foreach ($found as $a) {
            $out[(string) $a->getAttributeCode()] = $a;
        }

        return $out;
    }

    /** @return array<int, string> */
    private function categoryNames(): array
    {
        $out = [];
        foreach ($this->categories->create()->addAttributeToSelect('name')->addIsActiveFilter() as $c) {
            $out[(int) $c->getId()] = (string) $c->getName();
        }

        return $out;
    }
}
