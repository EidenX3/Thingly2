CREATE TABLE `order_fulfillment_emails` (
    `id` VARCHAR(191) NOT NULL,
    `orderId` VARCHAR(191) NOT NULL,
    `kind` ENUM('SHIPPED', 'DELIVERED') NOT NULL,
    `carrier` VARCHAR(100) NULL,
    `trackingNumber` VARCHAR(120) NULL,
    `dueAt` DATETIME(3) NULL DEFAULT CURRENT_TIMESTAMP(3),
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `sentAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `order_fulfillment_emails_dueAt_idx`(`dueAt`),
    UNIQUE INDEX `order_fulfillment_emails_orderId_kind_key`(`orderId`, `kind`),
    PRIMARY KEY (`id`),
    CONSTRAINT `order_fulfillment_emails_orderId_fkey` FOREIGN KEY (`orderId`) REFERENCES `orders`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
