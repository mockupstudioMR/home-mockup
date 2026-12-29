<?php
declare(strict_types=1);

namespace MockUpStudio\Planner\Block;

use Magento\Framework\View\Element\Template;
use MockUpStudio\Planner\Model\Config;

class Planner extends Template
{
    public function __construct(Template\Context $context, private readonly Config $plannerConfig, array $data = [])
    {
        parent::__construct($context, $data);
    }

    public function getKey(): string
    {
        return $this->plannerConfig->key();
    }
}
