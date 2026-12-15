-- Additive BI foundation. Existing order, payment, inventory, and cart records
-- remain intact. Historical product cost is intentionally left NULL because
-- the product's current cost is not evidence of its cost when sold.

ALTER TABLE `product_variants`
    ADD COLUMN `costPerItem` DECIMAL(12, 2) NULL;

ALTER TABLE `order_items`
    ADD COLUMN `unitCostSnapshot` DECIMAL(12, 2) NULL,
    ADD INDEX `order_items_productId_orderId_idx` (`productId`, `orderId`);

ALTER TABLE `orders`
    ADD INDEX `orders_customerEmail_createdAt_idx` (`customerEmail`, `createdAt`);

ALTER TABLE `cart_activities`
    MODIFY COLUMN `type` ENUM(
        'PRODUCT_VIEWED', 'CART_VIEWED', 'ITEM_ADDED', 'QUANTITY_CHANGED',
        'ITEM_REMOVED', 'CHECKOUT_STARTED', 'CHECKOUT_DETAILS_UPDATED',
        'ORDER_CONVERTED', 'SHIPPING_INFO_ADDED', 'PAYMENT_METHOD_SELECTED'
    ) NOT NULL;

CREATE TABLE `expense_categories` (
    `id` VARCHAR(191) NOT NULL,
    `name` VARCHAR(100) NOT NULL,
    `slug` VARCHAR(120) NOT NULL,
    `description` VARCHAR(255) NULL,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    UNIQUE INDEX `expense_categories_name_key` (`name`),
    UNIQUE INDEX `expense_categories_slug_key` (`slug`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci ENGINE=InnoDB;

INSERT INTO `expense_categories` (`id`, `name`, `slug`, `description`, `isActive`, `createdAt`, `updatedAt`) VALUES
    ('expense-cat-marketing', 'Marketing', 'marketing', 'Recorded advertising and marketing costs.', true, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3)),
    ('expense-cat-packaging', 'Packaging', 'packaging', 'Recorded packaging and fulfillment materials.', true, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3)),
    ('expense-cat-delivery', 'Delivery', 'delivery', 'Recorded courier and delivery costs.', true, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3)),
    ('expense-cat-return-delivery', 'Return delivery', 'return-delivery', 'Recorded return and failed-delivery costs.', true, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3)),
    ('expense-cat-payment-fees', 'Payment fees', 'payment-fees', 'Recorded payment processing charges.', true, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3)),
    ('expense-cat-operations', 'Operations', 'operations', 'Recorded operating expenses.', true, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3)),
    ('expense-cat-other', 'Other', 'other', 'Other manually recorded business expenses.', true, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3));

CREATE TABLE `business_expenses` (
    `id` VARCHAR(191) NOT NULL,
    `categoryId` VARCHAR(191) NOT NULL,
    `amount` DECIMAL(12, 2) NOT NULL,
    `description` VARCHAR(500) NOT NULL,
    `vendor` VARCHAR(160) NULL,
    `reference` VARCHAR(120) NULL,
    `incurredAt` DATETIME(3) NOT NULL,
    `recordedById` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    INDEX `business_expenses_incurredAt_categoryId_idx` (`incurredAt`, `categoryId`),
    INDEX `business_expenses_categoryId_incurredAt_idx` (`categoryId`, `incurredAt`),
    INDEX `business_expenses_recordedById_idx` (`recordedById`),
    PRIMARY KEY (`id`),
    CONSTRAINT `business_expenses_categoryId_fkey` FOREIGN KEY (`categoryId`) REFERENCES `expense_categories` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT `business_expenses_recordedById_fkey` FOREIGN KEY (`recordedById`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci ENGINE=InnoDB;

CREATE TABLE `inventory_movements` (
    `id` VARCHAR(191) NOT NULL,
    `eventKey` VARCHAR(191) NULL,
    `productId` VARCHAR(191) NULL,
    `variantId` VARCHAR(191) NULL,
    `actorUserId` VARCHAR(191) NULL,
    `type` ENUM('INITIAL_STOCK', 'ORDER_SALE', 'ORDER_CANCELLED', 'MANUAL_ADJUSTMENT', 'RESTOCK', 'RETURN_RESTOCK') NOT NULL,
    `quantityChange` INT NOT NULL,
    `stockBefore` INT NOT NULL,
    `stockAfter` INT NOT NULL,
    `referenceType` VARCHAR(40) NULL,
    `referenceId` VARCHAR(191) NULL,
    `note` VARCHAR(500) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    UNIQUE INDEX `inventory_movements_eventKey_key` (`eventKey`),
    INDEX `inventory_movements_productId_createdAt_idx` (`productId`, `createdAt`),
    INDEX `inventory_movements_variantId_createdAt_idx` (`variantId`, `createdAt`),
    INDEX `inventory_movements_type_createdAt_idx` (`type`, `createdAt`),
    INDEX `inventory_movements_referenceType_referenceId_idx` (`referenceType`, `referenceId`),
    INDEX `inventory_movements_actorUserId_idx` (`actorUserId`),
    PRIMARY KEY (`id`),
    CONSTRAINT `inventory_movements_productId_fkey` FOREIGN KEY (`productId`) REFERENCES `products` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT `inventory_movements_variantId_fkey` FOREIGN KEY (`variantId`) REFERENCES `product_variants` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT `inventory_movements_actorUserId_fkey` FOREIGN KEY (`actorUserId`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci ENGINE=InnoDB;

CREATE TABLE `refund_records` (
    `id` VARCHAR(191) NOT NULL,
    `orderId` VARCHAR(191) NOT NULL,
    `recordedById` VARCHAR(191) NULL,
    `amount` DECIMAL(12, 2) NOT NULL,
    `status` ENUM('RECORDED', 'PENDING', 'FAILED', 'VOIDED') NOT NULL DEFAULT 'RECORDED',
    `reference` VARCHAR(120) NULL,
    `note` VARCHAR(500) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX `refund_records_orderId_createdAt_idx` (`orderId`, `createdAt`),
    INDEX `refund_records_status_createdAt_idx` (`status`, `createdAt`),
    INDEX `refund_records_recordedById_idx` (`recordedById`),
    PRIMARY KEY (`id`),
    CONSTRAINT `refund_records_orderId_fkey` FOREIGN KEY (`orderId`) REFERENCES `orders` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `refund_records_recordedById_fkey` FOREIGN KEY (`recordedById`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci ENGINE=InnoDB;

CREATE TABLE `order_returns` (
    `id` VARCHAR(191) NOT NULL,
    `orderId` VARCHAR(191) NOT NULL,
    `status` ENUM('REQUESTED', 'APPROVED', 'RECEIVED', 'REJECTED', 'COMPLETED') NOT NULL DEFAULT 'REQUESTED',
    `reason` VARCHAR(500) NOT NULL,
    `reviewedById` VARCHAR(191) NULL,
    `refundAmount` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `requestedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `resolvedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    INDEX `order_returns_orderId_createdAt_idx` (`orderId`, `createdAt`),
    INDEX `order_returns_status_createdAt_idx` (`status`, `createdAt`),
    INDEX `order_returns_reviewedById_idx` (`reviewedById`),
    PRIMARY KEY (`id`),
    CONSTRAINT `order_returns_orderId_fkey` FOREIGN KEY (`orderId`) REFERENCES `orders` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `order_returns_reviewedById_fkey` FOREIGN KEY (`reviewedById`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci ENGINE=InnoDB;

CREATE TABLE `order_return_items` (
    `returnId` VARCHAR(191) NOT NULL,
    `orderItemId` VARCHAR(191) NOT NULL,
    `productId` VARCHAR(191) NULL,
    `variantId` VARCHAR(191) NULL,
    `quantity` INT NOT NULL,
    `unitPrice` DECIMAL(12, 2) NOT NULL,
    `unitCostSnapshot` DECIMAL(12, 2) NULL,
    INDEX `order_return_items_productId_idx` (`productId`),
    INDEX `order_return_items_variantId_idx` (`variantId`),
    PRIMARY KEY (`returnId`, `orderItemId`),
    CONSTRAINT `order_return_items_returnId_fkey` FOREIGN KEY (`returnId`) REFERENCES `order_returns` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `order_return_items_orderItemId_fkey` FOREIGN KEY (`orderItemId`) REFERENCES `order_items` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT `order_return_items_productId_fkey` FOREIGN KEY (`productId`) REFERENCES `products` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT `order_return_items_variantId_fkey` FOREIGN KEY (`variantId`) REFERENCES `product_variants` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci ENGINE=InnoDB;

CREATE TABLE `marketing_attributions` (
    `id` VARCHAR(191) NOT NULL,
    `orderId` VARCHAR(191) NOT NULL,
    `source` VARCHAR(160) NULL,
    `medium` VARCHAR(160) NULL,
    `campaign` VARCHAR(200) NULL,
    `term` VARCHAR(200) NULL,
    `content` VARCHAR(200) NULL,
    `landingPage` VARCHAR(512) NULL,
    `referrer` VARCHAR(512) NULL,
    `capturedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    UNIQUE INDEX `marketing_attributions_orderId_key` (`orderId`),
    INDEX `marketing_attributions_source_capturedAt_idx` (`source`, `capturedAt`),
    INDEX `marketing_attributions_campaign_capturedAt_idx` (`campaign`, `capturedAt`),
    PRIMARY KEY (`id`),
    CONSTRAINT `marketing_attributions_orderId_fkey` FOREIGN KEY (`orderId`) REFERENCES `orders` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci ENGINE=InnoDB;

-- Backfill auditable refund totals already recorded on orders. These rows are
-- labeled as legacy entries; order.refundedAmount remains the aggregate source
-- of truth to avoid double counting.
INSERT INTO `refund_records` (`id`, `orderId`, `amount`, `status`, `note`, `createdAt`)
SELECT CONCAT('legacy-refund-', SHA2(`id`, 256)), `id`, `refundedAmount`, 'RECORDED', 'Migrated from existing order refund total; transaction details unavailable.', `updatedAt`
FROM `orders`
WHERE `refundedAmount` > 0;
