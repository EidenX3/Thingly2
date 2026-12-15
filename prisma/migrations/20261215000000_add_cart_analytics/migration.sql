CREATE TABLE `shopping_carts` (
  `id` VARCHAR(191) NOT NULL,
  `sessionHash` CHAR(64) NULL,
  `userId` VARCHAR(191) NULL,
  `customerName` VARCHAR(120) NULL,
  `customerEmail` VARCHAR(191) NULL,
  `customerPhone` VARCHAR(32) NULL,
  `status` ENUM('ACTIVE', 'ABANDONED', 'CONVERTED') NOT NULL DEFAULT 'ACTIVE',
  `orderId` VARCHAR(191) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `lastActivityAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `abandonedAt` DATETIME(3) NULL,
  UNIQUE INDEX `shopping_carts_sessionHash_key` (`sessionHash`),
  UNIQUE INDEX `shopping_carts_orderId_key` (`orderId`),
  INDEX `shopping_carts_userId_status_lastActivityAt_idx` (`userId`, `status`, `lastActivityAt`),
  INDEX `shopping_carts_status_lastActivityAt_idx` (`status`, `lastActivityAt`),
  INDEX `shopping_carts_createdAt_idx` (`createdAt`),
  PRIMARY KEY (`id`),
  CONSTRAINT `shopping_carts_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `shopping_carts_orderId_fkey` FOREIGN KEY (`orderId`) REFERENCES `orders` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `cart_lines` (
  `id` VARCHAR(191) NOT NULL,
  `cartId` VARCHAR(191) NOT NULL,
  `lineKey` VARCHAR(390) NOT NULL,
  `productId` VARCHAR(191) NULL,
  `variantId` VARCHAR(191) NULL,
  `productName` VARCHAR(200) NOT NULL,
  `variantName` VARCHAR(160) NULL,
  `productSku` VARCHAR(100) NOT NULL,
  `productImage` VARCHAR(512) NOT NULL,
  `unitPrice` DECIMAL(12, 2) NOT NULL,
  `quantity` INTEGER NOT NULL DEFAULT 1,
  `isActive` BOOLEAN NOT NULL DEFAULT true,
  `firstAddedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `lastAddedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  UNIQUE INDEX `cart_lines_cartId_lineKey_key` (`cartId`, `lineKey`),
  INDEX `cart_lines_cartId_isActive_idx` (`cartId`, `isActive`),
  INDEX `cart_lines_productId_isActive_idx` (`productId`, `isActive`),
  PRIMARY KEY (`id`),
  CONSTRAINT `cart_lines_cartId_fkey` FOREIGN KEY (`cartId`) REFERENCES `shopping_carts` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `cart_lines_productId_fkey` FOREIGN KEY (`productId`) REFERENCES `products` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `cart_lines_variantId_fkey` FOREIGN KEY (`variantId`) REFERENCES `product_variants` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `cart_activities` (
  `id` VARCHAR(191) NOT NULL,
  `cartId` VARCHAR(191) NOT NULL,
  `eventKey` VARCHAR(80) NOT NULL,
  `type` ENUM('ITEM_ADDED', 'QUANTITY_CHANGED', 'ITEM_REMOVED', 'CHECKOUT_STARTED', 'CHECKOUT_DETAILS_UPDATED', 'ORDER_CONVERTED') NOT NULL,
  `productId` VARCHAR(191) NULL,
  `variantId` VARCHAR(191) NULL,
  `productName` VARCHAR(200) NULL,
  `variantName` VARCHAR(160) NULL,
  `productSku` VARCHAR(100) NULL,
  `productImage` VARCHAR(512) NULL,
  `unitPrice` DECIMAL(12, 2) NULL,
  `quantity` INTEGER NOT NULL DEFAULT 0,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `cart_activities_eventKey_key` (`eventKey`),
  INDEX `cart_activities_cartId_createdAt_idx` (`cartId`, `createdAt`),
  INDEX `cart_activities_productId_type_createdAt_idx` (`productId`, `type`, `createdAt`),
  INDEX `cart_activities_type_createdAt_idx` (`type`, `createdAt`),
  PRIMARY KEY (`id`),
  CONSTRAINT `cart_activities_cartId_fkey` FOREIGN KEY (`cartId`) REFERENCES `shopping_carts` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `cart_activities_productId_fkey` FOREIGN KEY (`productId`) REFERENCES `products` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `cart_activities_variantId_fkey` FOREIGN KEY (`variantId`) REFERENCES `product_variants` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `cart_analytics_settings` (
  `id` VARCHAR(40) NOT NULL DEFAULT 'default',
  `abandonedAfterMinutes` INTEGER NOT NULL DEFAULT 60,
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

INSERT INTO `cart_analytics_settings` (`id`, `abandonedAfterMinutes`, `updatedAt`)
VALUES ('default', 60, CURRENT_TIMESTAMP(3));
