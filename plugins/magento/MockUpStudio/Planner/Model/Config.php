<?php
declare(strict_types=1);

namespace MockUpStudio\Planner\Model;

use Magento\Framework\App\Config\ScopeConfigInterface;
use Magento\Store\Model\ScopeInterface;

class Config
{
    public function __construct(private readonly ScopeConfigInterface $config)
    {
    }

    /** The shop's key, or '' while it isn't set. */
    public function key(): string
    {
        $key = strtolower(trim((string) $this->config->getValue('mockupstudio/planner/key', ScopeInterface::SCOPE_STORE)));

        return preg_match('/^ms_[0-9a-f]{32}$/', $key) === 1 ? $key : '';
    }
}
