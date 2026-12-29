<?php
declare(strict_types=1);

namespace MockUpStudio\Planner\Controller\Feed;

use Magento\Framework\App\Action\HttpGetActionInterface;
use Magento\Framework\App\RequestInterface;
use Magento\Framework\Controller\Result\JsonFactory;
use Magento\Framework\Controller\ResultInterface;
use MockUpStudio\Planner\Model\Config;
use MockUpStudio\Planner\Model\ProductFeed;

class Index implements HttpGetActionInterface
{
    public function __construct(private readonly RequestInterface $request, private readonly JsonFactory $json, private readonly Config $config, private readonly ProductFeed $feed)
    {
    }

    public function execute(): ResultInterface
    {
        $result = $this->json->create()->setHeader('Cache-Control', 'no-store', true);
        $key = $this->config->key();
        if ($key === '') {
            return $result->setHttpResponseCode(404)->setData(['error' => 'The room planner is not set up.']);
        }

        return $result->setData(['format' => 'mockup-feed/1', 'key' => $key, 'plugin' => '1.0.0'] + $this->feed->page(max(1, (int) $this->request->getParam('page', 1))));
    }
}
