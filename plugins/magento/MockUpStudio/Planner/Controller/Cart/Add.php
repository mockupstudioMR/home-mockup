<?php
declare(strict_types=1);

namespace MockUpStudio\Planner\Controller\Cart;

use Magento\Catalog\Api\ProductRepositoryInterface;
use Magento\Checkout\Model\Cart;
use Magento\Framework\App\Action\HttpPostActionInterface;
use Magento\Framework\App\CsrfAwareActionInterface;
use Magento\Framework\App\Request\Http;
use Magento\Framework\App\Request\InvalidRequestException;
use Magento\Framework\App\RequestInterface;
use Magento\Framework\Controller\Result\JsonFactory;
use Magento\Framework\Controller\ResultInterface;
use Magento\Framework\Exception\LocalizedException;
use Magento\Store\Model\StoreManagerInterface;
use Psr\Log\LoggerInterface;

class Add implements HttpPostActionInterface, CsrfAwareActionInterface
{
    public function __construct(
        private readonly Http $request,
        private readonly JsonFactory $json,
        private readonly Cart $cart,
        private readonly ProductRepositoryInterface $products,
        private readonly StoreManagerInterface $stores,
        private readonly LoggerInterface $logger,
    ) {
    }

    public function execute(): ResultInterface
    {
        $data = json_decode((string) $this->request->getContent(), true);
        $items = is_array($data['items'] ?? null) ? array_slice($data['items'], 0, 100) : [];
        $added = 0;
        $errors = [];
        foreach ($items as $i) {
            try {
                // loaded fresh each time: the cart changes the product it is given
                $product = $this->products->getById((int) ($i['cartId'] ?? 0), false, (int) $this->stores->getStore()->getId(), true);
                $this->cart->addProduct($product, ['qty' => min(99, max(1, (int) ($i['quantity'] ?? 1)))]);
                $added++;
            } catch (LocalizedException $e) {
                $errors[] = $e->getMessage();
            } catch (\Throwable $e) {
                $this->logger->error($e);
                $errors[] = (string) __('One piece could not be added.');
            }
        }
        if ($added > 0) {
            try {
                $this->cart->save();
            } catch (\Throwable $e) {
                $this->logger->error($e);

                return $this->json->create()->setData(['ok' => false, 'error' => (string) __('The cart could not be saved.')]);
            }
        }
        if ($errors !== [] || $added === 0) {
            $rest = $added > 0 ? __('The rest is in your cart.') . ' ' : '';

            return $this->json->create()->setData(['ok' => false, 'error' => $rest . (implode(' ', array_unique($errors)) ?: __('Nothing to add.'))]);
        }

        return $this->json->create()->setData(['ok' => true]);
    }

    public function createCsrfValidationException(RequestInterface $request): ?InvalidRequestException
    {
        return new InvalidRequestException($this->json->create()->setHttpResponseCode(403)->setData(['ok' => false, 'error' => 'Not allowed.']));
    }

    /** JSON sent with this header can only come from the shop's own page: a browser never lets another site send it. */
    public function validateForCsrf(RequestInterface $request): ?bool
    {
        return $request instanceof Http && $request->isXmlHttpRequest() && str_starts_with((string) $request->getHeader('Content-Type'), 'application/json');
    }
}
