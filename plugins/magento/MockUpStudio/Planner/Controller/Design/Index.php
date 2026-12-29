<?php
declare(strict_types=1);

namespace MockUpStudio\Planner\Controller\Design;

use Magento\Framework\App\Action\HttpGetActionInterface;
use Magento\Framework\Controller\Result\ForwardFactory;
use Magento\Framework\Controller\ResultInterface;
use Magento\Framework\View\Result\PageFactory;
use MockUpStudio\Planner\Model\Config;

class Index implements HttpGetActionInterface
{
    public function __construct(private readonly PageFactory $pages, private readonly ForwardFactory $forwards, private readonly Config $config)
    {
    }

    public function execute(): ResultInterface
    {
        if ($this->config->key() === '') {
            return $this->forwards->create()->forward('noroute');
        }
        $page = $this->pages->create();
        $page->getConfig()->getTitle()->set(__('Design your room'));

        return $page;
    }
}
