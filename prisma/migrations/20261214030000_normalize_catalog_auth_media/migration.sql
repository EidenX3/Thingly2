-- Preserve existing rows while moving PascalCase tables to normalized names.
ALTER TABLE `Address` DROP FOREIGN KEY `Address_userId_fkey`;
ALTER TABLE `Product` DROP FOREIGN KEY `Product_categoryId_fkey`;
ALTER TABLE `Order` DROP FOREIGN KEY `Order_userId_fkey`;
ALTER TABLE `OrderItem` DROP FOREIGN KEY `OrderItem_orderId_fkey`;
ALTER TABLE `OrderItem` DROP FOREIGN KEY `OrderItem_productId_fkey`;
ALTER TABLE `Payment` DROP FOREIGN KEY `Payment_orderId_fkey`;
ALTER TABLE `Payment` DROP FOREIGN KEY `Payment_verifiedBy_fkey`;
ALTER TABLE `Review` DROP FOREIGN KEY `Review_productId_fkey`;
ALTER TABLE `Review` DROP FOREIGN KEY `Review_userId_fkey`;
ALTER TABLE `AdminPermission` DROP FOREIGN KEY `AdminPermission_userId_fkey`;

RENAME TABLE
  `User` TO `users`,
  `Address` TO `addresses`,
  `Category` TO `categories`,
  `Product` TO `products`,
  `Order` TO `orders`,
  `OrderItem` TO `order_items`,
  `Payment` TO `payments`,
  `Coupon` TO `coupons`,
  `Review` TO `reviews`,
  `StoreSetting` TO `store_settings`,
  `AdminPermission` TO `admin_permissions`;

-- Rename old indexes so generated alters apply to the right names.
ALTER TABLE `users` RENAME INDEX `User_email_key` TO `users_email_key`, RENAME INDEX `User_phone_idx` TO `users_phone_idx`, RENAME INDEX `User_role_idx` TO `users_role_idx`;
ALTER TABLE `addresses` RENAME INDEX `Address_userId_idx` TO `addresses_userId_idx`;
ALTER TABLE `categories` RENAME INDEX `Category_slug_key` TO `categories_slug_key`, RENAME INDEX `Category_sortOrder_idx` TO `categories_sortOrder_idx`, RENAME INDEX `Category_status_idx` TO `categories_status_idx`;
ALTER TABLE `products` RENAME INDEX `Product_slug_key` TO `products_slug_key`, RENAME INDEX `Product_sku_key` TO `products_sku_key`, RENAME INDEX `Product_categoryId_idx` TO `products_categoryId_idx`, RENAME INDEX `Product_status_idx` TO `products_status_idx`, RENAME INDEX `Product_featured_idx` TO `products_featured_idx`;
ALTER TABLE `orders` RENAME INDEX `Order_orderNumber_key` TO `orders_orderNumber_key`, RENAME INDEX `Order_idempotencyKey_key` TO `orders_idempotencyKey_key`, RENAME INDEX `Order_userId_idx` TO `orders_userId_idx`, RENAME INDEX `Order_customerEmail_idx` TO `orders_customerEmail_idx`, RENAME INDEX `Order_customerPhone_idx` TO `orders_customerPhone_idx`, RENAME INDEX `Order_orderStatus_idx` TO `orders_orderStatus_idx`, RENAME INDEX `Order_createdAt_idx` TO `orders_createdAt_idx`;
ALTER TABLE `order_items` RENAME INDEX `OrderItem_orderId_idx` TO `order_items_orderId_idx`, RENAME INDEX `OrderItem_productId_idx` TO `order_items_productId_idx`;
ALTER TABLE `payments` RENAME INDEX `Payment_orderId_idx` TO `payments_orderId_idx`, RENAME INDEX `Payment_transactionId_idx` TO `payments_transactionId_idx`, RENAME INDEX `Payment_status_idx` TO `payments_status_idx`, RENAME INDEX `Payment_verifiedBy_idx` TO `payments_verifiedBy_idx`;
ALTER TABLE `coupons` RENAME INDEX `Coupon_code_key` TO `coupons_code_key`, RENAME INDEX `Coupon_active_idx` TO `coupons_active_idx`;
ALTER TABLE `reviews` RENAME INDEX `Review_productId_idx` TO `reviews_productId_idx`, RENAME INDEX `Review_userId_idx` TO `reviews_userId_idx`, RENAME INDEX `Review_status_idx` TO `reviews_status_idx`;
ALTER TABLE `store_settings` RENAME INDEX `StoreSetting_key_key` TO `store_settings_key_key`;
ALTER TABLE `admin_permissions` RENAME INDEX `AdminPermission_userId_idx` TO `admin_permissions_userId_idx`, RENAME INDEX `AdminPermission_userId_permission_key` TO `admin_permissions_userId_permission_key`;
-- DropIndex
DROP INDEX `products_status_idx` ON `products`;

-- DropIndex
DROP INDEX `orders_customerPhone_idx` ON `orders`;

-- DropIndex
DROP INDEX `orders_orderStatus_idx` ON `orders`;

-- DropIndex
DROP INDEX `orders_createdAt_idx` ON `orders`;

-- DropIndex
DROP INDEX `payments_transactionId_idx` ON `payments`;

-- DropIndex
DROP INDEX `coupons_active_idx` ON `coupons`;

-- DropIndex
DROP INDEX `reviews_status_idx` ON `reviews`;

-- AlterTable
ALTER TABLE `users` ADD COLUMN `firebaseUid` VARCHAR(128) NULL;

-- AlterTable
ALTER TABLE `products` ADD COLUMN `badge` VARCHAR(80) NULL, ADD COLUMN `badgeMode` ENUM('AUTO', 'MANUAL', 'NONE') NOT NULL DEFAULT 'AUTO', ADD COLUMN `dimensions` VARCHAR(255) NOT NULL DEFAULT 'Standard Studio Size';
ALTER TABLE `products` ALTER COLUMN `rating` SET DEFAULT 0.00;

-- AlterTable
ALTER TABLE `orders` ADD COLUMN `couponId` VARCHAR(191) NULL;

-- AlterTable
ALTER TABLE `order_items` MODIFY `variantId` VARCHAR(191) NULL;

-- AlterTable
ALTER TABLE `payments` ADD COLUMN `provider` ENUM('BKASH_SEND_MONEY', 'COD') NULL;

-- AlterTable
ALTER TABLE `reviews` MODIFY `status` ENUM('PENDING', 'APPROVED', 'HIDDEN') NOT NULL DEFAULT 'PENDING';

-- CreateTable
CREATE TABLE `product_variants` (
    `id` VARCHAR(191) NOT NULL,
    `productId` VARCHAR(191) NOT NULL,
    `name` VARCHAR(160) NOT NULL,
    `colorOption` VARCHAR(100) NOT NULL DEFAULT 'Default',
    `plugOption` VARCHAR(100) NOT NULL DEFAULT 'None',
    `sku` VARCHAR(100) NOT NULL,
    `price` DECIMAL(12, 2) NOT NULL,
    `stock` INTEGER NOT NULL DEFAULT 0,
    `mediaId` VARCHAR(191) NULL,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `product_variants_sku_key`(`sku`),
    INDEX `product_variants_productId_sortOrder_idx`(`productId`, `sortOrder`),
    INDEX `product_variants_mediaId_idx`(`mediaId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `product_media` (
    `id` VARCHAR(191) NOT NULL,
    `productId` VARCHAR(191) NOT NULL,
    `url` VARCHAR(512) NOT NULL,
    `displayName` VARCHAR(120) NOT NULL,
    `mediaType` ENUM('IMAGE', 'VIDEO') NOT NULL DEFAULT 'IMAGE',
    `publicId` VARCHAR(512) NULL,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `product_media_productId_sortOrder_idx`(`productId`, `sortOrder`),
    INDEX `product_media_publicId_idx`(`publicId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `tags` (
    `id` VARCHAR(191) NOT NULL,
    `name` VARCHAR(60) NOT NULL,
    `slug` VARCHAR(80) NOT NULL,
    `isSystem` BOOLEAN NOT NULL DEFAULT false,

    UNIQUE INDEX `tags_name_key`(`name`),
    UNIQUE INDEX `tags_slug_key`(`slug`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `product_tags` (
    `productId` VARCHAR(191) NOT NULL,
    `tagId` VARCHAR(191) NOT NULL,

    INDEX `product_tags_tagId_productId_idx`(`tagId`, `productId`),
    PRIMARY KEY (`productId`, `tagId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `order_status_history` (
    `id` VARCHAR(191) NOT NULL,
    `orderId` VARCHAR(191) NOT NULL,
    `actorUserId` VARCHAR(191) NULL,
    `previousFulfillmentStatus` ENUM('PENDING', 'PROCESSING', 'SHIPPED', 'DELIVERED', 'CANCELLED') NULL,
    `nextFulfillmentStatus` ENUM('PENDING', 'PROCESSING', 'SHIPPED', 'DELIVERED', 'CANCELLED') NULL,
    `previousPaymentStatus` ENUM('PENDING', 'PENDING_VERIFICATION', 'UNPAID', 'PAID', 'REJECTED', 'PARTIAL_REFUND', 'REFUNDED') NULL,
    `nextPaymentStatus` ENUM('PENDING', 'PENDING_VERIFICATION', 'UNPAID', 'PAID', 'REJECTED', 'PARTIAL_REFUND', 'REFUNDED') NULL,
    `note` VARCHAR(500) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `order_status_history_orderId_createdAt_idx`(`orderId`, `createdAt`),
    INDEX `order_status_history_actorUserId_idx`(`actorUserId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `coupon_redemptions` (
    `id` VARCHAR(191) NOT NULL,
    `couponId` VARCHAR(191) NULL,
    `orderId` VARCHAR(191) NOT NULL,
    `code` VARCHAR(60) NOT NULL,
    `discount` DECIMAL(12, 2) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `coupon_redemptions_orderId_key`(`orderId`),
    INDEX `coupon_redemptions_couponId_createdAt_idx`(`couponId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `review_media` (
    `id` VARCHAR(191) NOT NULL,
    `reviewId` VARCHAR(191) NOT NULL,
    `type` ENUM('IMAGE', 'VIDEO') NOT NULL,
    `url` VARCHAR(512) NOT NULL,
    `publicId` VARCHAR(512) NULL,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `review_media_reviewId_sortOrder_idx`(`reviewId`, `sortOrder`),
    INDEX `review_media_publicId_idx`(`publicId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `audit_logs` (
    `id` VARCHAR(191) NOT NULL,
    `actorUserId` VARCHAR(191) NULL,
    `action` VARCHAR(100) NOT NULL,
    `entityType` VARCHAR(80) NOT NULL,
    `entityId` VARCHAR(191) NULL,
    `metadata` JSON NULL,
    `ipAddress` VARCHAR(45) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `audit_logs_actorUserId_createdAt_idx`(`actorUserId`, `createdAt` DESC),
    INDEX `audit_logs_entityType_entityId_createdAt_idx`(`entityType`, `entityId`, `createdAt` DESC),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Preserve valid product gallery items as relational media rows.
INSERT INTO `product_media` (`id`, `productId`, `url`, `displayName`, `mediaType`, `publicId`, `sortOrder`, `createdAt`)
SELECT CONCAT('legacy-media-', LEFT(SHA2(CONCAT(src.productId, ':', src.cleanUrl), 256), 32)),
       src.productId,
       src.cleanUrl,
       LEFT(COALESCE(NULLIF(src.customName, ''), SUBSTRING_INDEX(src.cleanUrl, '/', -1)), 120),
       'IMAGE',
       NULL,
       src.sortOrder - 1,
       src.createdAt
FROM (
  SELECT candidates.*,
         ROW_NUMBER() OVER (PARTITION BY candidates.productId, candidates.cleanUrl ORDER BY candidates.sortOrder) AS urlRank
  FROM (
    SELECT p.`id` AS productId,
           CASE WHEN j.imageUrl LIKE '/src/assets/images/%'
                THEN REPLACE(j.imageUrl, '/src/assets/images/', '/products/')
                ELSE j.imageUrl END AS cleanUrl,
           CASE WHEN JSON_TYPE(p.`imageMetadata`) = 'OBJECT'
                THEN NULLIF(JSON_UNQUOTE(JSON_EXTRACT(
                  p.`imageMetadata`, CONCAT('$.imageNames.', JSON_QUOTE(j.imageUrl))
                )), 'null')
                ELSE NULL END AS customName,
           j.ordinal AS sortOrder,
           p.`createdAt` AS createdAt
    FROM `products` p
    JOIN JSON_TABLE(p.`images`, '$[*]' COLUMNS (
      imageUrl VARCHAR(2048) PATH '$' NULL ON EMPTY NULL ON ERROR,
      ordinal FOR ORDINALITY
    )) j
    WHERE CHAR_LENGTH(j.imageUrl) <= 512
      AND (j.imageUrl LIKE 'https://%' OR j.imageUrl LIKE '/src/assets/images/%'
           OR j.imageUrl LIKE '/products/%' OR j.imageUrl LIKE 'svg:%')
  ) candidates
) src
WHERE src.urlRank = 1;

INSERT INTO `product_media` (`id`, `productId`, `url`, `displayName`, `mediaType`, `publicId`, `sortOrder`, `createdAt`)
SELECT CONCAT('legacy-fallback-', LEFT(SHA2(p.`id`, 256), 32)),
       p.`id`,
       'svg:moon-lamp',
       'Studio graphic',
       'IMAGE',
       NULL,
       0,
       p.`createdAt`
FROM `products` p
WHERE NOT EXISTS (SELECT 1 FROM `product_media` m WHERE m.`productId` = p.`id`);

-- Extract variants and map their image URLs to product_media.id.
CREATE TEMPORARY TABLE _thingly_variant_import AS
SELECT variantData.*,
       ROW_NUMBER() OVER (PARTITION BY variantData.sourceVariantId ORDER BY variantData.productId, variantData.sortOrder) AS idRank,
       ROW_NUMBER() OVER (PARTITION BY LOWER(variantData.baseSku) ORDER BY variantData.productId, variantData.sortOrder) AS skuRank
FROM (
  SELECT p.`id` AS productId,
         CASE
           WHEN NULLIF(j.variantId, '') IS NULL THEN CONCAT('legacy-var-', LEFT(SHA2(CONCAT(p.`id`, ':', j.ordinal), 256), 32))
           WHEN CHAR_LENGTH(j.variantId) <= 191 THEN j.variantId
           ELSE CONCAT('legacy-var-', LEFT(SHA2(CONCAT(p.`id`, ':', j.ordinal), 256), 32))
         END AS sourceVariantId,
         LEFT(COALESCE(NULLIF(j.variantName, ''), 'Standard Option'), 160) AS variantName,
         LEFT(COALESCE(NULLIF(j.colorOption, ''), 'Default'), 100) AS colorOption,
         LEFT(COALESCE(NULLIF(j.plugOption, ''), 'None'), 100) AS plugOption,
         LEFT(COALESCE(NULLIF(j.variantSku, ''), CONCAT(LEFT(p.`sku`, 70), '-VAR-', j.ordinal)), 100) AS baseSku,
         CAST(COALESCE(NULLIF(j.variantPrice, ''), '0') AS DECIMAL(12,2)) AS variantPrice,
         GREATEST(0, CAST(COALESCE(NULLIF(j.variantStock, ''), '0') AS SIGNED)) AS variantStock,
         j.imageUrl AS imageUrl,
         j.ordinal - 1 AS sortOrder,
         p.`createdAt` AS createdAt,
         p.`updatedAt` AS updatedAt
  FROM `products` p
  JOIN JSON_TABLE(p.`specifications`, '$.variants[*]' COLUMNS (
    variantId VARCHAR(512) PATH '$.id' NULL ON EMPTY NULL ON ERROR,
    variantName VARCHAR(512) PATH '$.name' NULL ON EMPTY NULL ON ERROR,
    colorOption VARCHAR(256) PATH '$.colorOption' NULL ON EMPTY NULL ON ERROR,
    plugOption VARCHAR(256) PATH '$.plugOption' NULL ON EMPTY NULL ON ERROR,
    variantSku VARCHAR(512) PATH '$.sku' NULL ON EMPTY NULL ON ERROR,
    variantPrice VARCHAR(64) PATH '$.price' NULL ON EMPTY NULL ON ERROR,
    variantStock VARCHAR(64) PATH '$.stock' NULL ON EMPTY NULL ON ERROR,
    imageUrl VARCHAR(2048) PATH '$.imageUrl' NULL ON EMPTY NULL ON ERROR,
    ordinal FOR ORDINALITY
  )) j
) variantData;

INSERT INTO `product_variants` (`id`, `productId`, `name`, `colorOption`, `plugOption`, `sku`, `price`, `stock`, `mediaId`, `sortOrder`, `createdAt`, `updatedAt`)
SELECT CASE WHEN v.idRank = 1 THEN v.sourceVariantId
            ELSE CONCAT('legacy-var-', LEFT(SHA2(CONCAT(v.productId, ':', v.sortOrder), 256), 32)) END,
       v.productId,
       v.variantName,
       v.colorOption,
       v.plugOption,
       CASE WHEN v.skuRank = 1 THEN v.baseSku
            ELSE LEFT(CONCAT(LEFT(v.baseSku, 78), '-', LEFT(SHA2(CONCAT(v.productId, ':', v.sortOrder), 256), 16)), 100) END,
       v.variantPrice,
       v.variantStock,
       (SELECT m.`id`
        FROM `product_media` m
        WHERE m.`productId` = v.productId
          AND m.`url` = CASE WHEN v.imageUrl LIKE '/src/assets/images/%'
                             THEN REPLACE(v.imageUrl, '/src/assets/images/', '/products/')
                             ELSE v.imageUrl END
        ORDER BY m.`sortOrder`
        LIMIT 1),
       v.sortOrder,
       v.createdAt,
       v.updatedAt
FROM _thingly_variant_import v;

UPDATE `products` p
JOIN (
  SELECT `productId`, SUM(`stock`) AS totalStock
  FROM `product_variants`
  GROUP BY `productId`
) v ON v.`productId` = p.`id`
SET p.`stock` = v.totalStock;

UPDATE `order_items` oi
JOIN _thingly_variant_import v
  ON v.productId = oi.`productId` AND v.sourceVariantId = oi.`variantId`
SET oi.`variantId` = CASE WHEN v.idRank = 1 THEN v.sourceVariantId
                          ELSE CONCAT('legacy-var-', LEFT(SHA2(CONCAT(v.productId, ':', v.sortOrder), 256), 32)) END;

UPDATE `order_items` oi
LEFT JOIN `product_variants` v ON v.`id` = oi.`variantId`
SET oi.`variantId` = NULL
WHERE oi.`variantId` IS NOT NULL AND v.`id` IS NULL;

DROP TEMPORARY TABLE _thingly_variant_import;

-- Normalize old JSON tags into tags and product_tags.
INSERT INTO `tags` (`id`, `name`, `slug`, `isSystem`)
SELECT CONCAT('legacy-tag-', LEFT(SHA2(d.tagKey, 256), 32)),
       LEFT(d.tagName, 60),
       CONCAT('tag-', LEFT(SHA2(d.tagKey, 256), 32)),
       LOWER(d.tagName) IN ('trending', 'viral', 'limited run', 'giftable', 'rgb', 'wireless')
FROM (
  SELECT LOWER(TRIM(j.tagName)) AS tagKey, MIN(TRIM(j.tagName)) AS tagName
  FROM `products` p
  JOIN JSON_TABLE(p.`specifications`, '$.tags[*]' COLUMNS (
    tagName VARCHAR(256) PATH '$' NULL ON EMPTY NULL ON ERROR
  )) j
  WHERE NULLIF(TRIM(j.tagName), '') IS NOT NULL
  GROUP BY LOWER(TRIM(j.tagName))
) d;

INSERT IGNORE INTO `product_tags` (`productId`, `tagId`)
SELECT p.`id`, t.`id`
FROM `products` p
JOIN JSON_TABLE(p.`specifications`, '$.tags[*]' COLUMNS (
  tagName VARCHAR(256) PATH '$' NULL ON EMPTY NULL ON ERROR
)) j
JOIN `tags` t ON LOWER(t.`name`) = LOWER(TRIM(j.tagName))
WHERE NULLIF(TRIM(j.tagName), '') IS NOT NULL;

UPDATE `categories`
SET `image` = REPLACE(`image`, '/src/assets/images/', '/products/')
WHERE `image` LIKE '/src/assets/images/%';

UPDATE `categories`
SET `image` = '/products/product_sunset_lamp_1797063300076.jpg'
WHERE `image` LIKE '/uploads/%' OR `image` LIKE 'data:%';

-- Canonicalize existing phone values so indexed tracking queries only load the matching customer's orders.
UPDATE `orders`
SET `customerPhone` = CASE
  WHEN REGEXP_REPLACE(`customerPhone`, '[^0-9]', '') REGEXP '^8801[3-9][0-9]{8}$'
    THEN CONCAT('0', SUBSTRING(REGEXP_REPLACE(`customerPhone`, '[^0-9]', ''), 4))
  WHEN REGEXP_REPLACE(`customerPhone`, '[^0-9]', '') REGEXP '^01[3-9][0-9]{8}$'
    THEN REGEXP_REPLACE(`customerPhone`, '[^0-9]', '')
  ELSE LEFT(REGEXP_REPLACE(`customerPhone`, '[^0-9]', ''), 32)
END;

-- Backfill normalized payment provider/bKash rows, creating a record for orders without a payment row.
CREATE TEMPORARY TABLE _thingly_latest_payment AS
SELECT ranked.id, ranked.orderId
FROM (
  SELECT p.`id` AS id, p.`orderId` AS orderId,
         ROW_NUMBER() OVER (PARTITION BY p.`orderId` ORDER BY p.`createdAt` DESC, p.`id` DESC) AS rowRank
  FROM `payments` p
) ranked
WHERE ranked.rowRank = 1;

UPDATE `payments` p
JOIN _thingly_latest_payment latest ON latest.id = p.`id`
JOIN `orders` o ON o.`id` = latest.orderId
SET p.`provider` = CASE WHEN p.`method` = 'COD' THEN 'COD' ELSE 'BKASH_SEND_MONEY' END,
    p.`senderPhone` = COALESCE(p.`senderPhone`, o.`bkashNumber`),
    p.`transactionId` = COALESCE(p.`transactionId`, o.`transactionId`),
    p.`status` = o.`paymentStatus`;

UPDATE `payments` p
SET p.`provider` = CASE WHEN p.`method` = 'COD' THEN 'COD' ELSE 'BKASH_SEND_MONEY' END
WHERE p.`provider` IS NULL;

INSERT INTO `payments` (`id`, `orderId`, `method`, `provider`, `senderPhone`, `transactionId`, `amount`, `status`, `verifiedBy`, `verifiedAt`, `notes`, `createdAt`, `updatedAt`)
SELECT CONCAT('legacy-payment-', LEFT(SHA2(o.`id`, 256), 32)),
       o.`id`,
       o.`paymentMethod`,
       CASE WHEN o.`paymentMethod` = 'COD' THEN 'COD' ELSE 'BKASH_SEND_MONEY' END,
       o.`bkashNumber`,
       o.`transactionId`,
       o.`total`,
       o.`paymentStatus`,
       NULL,
       NULL,
       NULL,
       o.`createdAt`,
       o.`updatedAt`
FROM `orders` o
WHERE NOT EXISTS (SELECT 1 FROM `payments` p WHERE p.`orderId` = o.`id`);

UPDATE `payments`
SET `notes` = LEFT(CONCAT(COALESCE(`notes`, ''), ' Legacy rejected TrxID: ', `transactionId`), 255)
WHERE `status` = 'REJECTED' AND `transactionId` IS NOT NULL;
UPDATE `payments` SET `transactionId` = NULL WHERE `status` = 'REJECTED';

CREATE TEMPORARY TABLE _thingly_duplicate_transaction_ids AS
SELECT duplicateRows.id, duplicateRows.transactionId, duplicateRows.rowRank
FROM (
  SELECT p.`id` AS id, p.`transactionId` AS transactionId,
         ROW_NUMBER() OVER (
           PARTITION BY p.`transactionId`
           ORDER BY CASE p.`status` WHEN 'PAID' THEN 0 WHEN 'PENDING_VERIFICATION' THEN 1 ELSE 2 END,
                    p.`createdAt`, p.`id`
         ) AS rowRank
  FROM `payments` p
  WHERE p.`transactionId` IS NOT NULL
) duplicateRows;

UPDATE `payments` p
JOIN _thingly_duplicate_transaction_ids duplicates ON duplicates.id = p.`id`
SET p.`notes` = LEFT(CONCAT(COALESCE(p.`notes`, ''), ' Legacy duplicate TrxID: ', duplicates.transactionId), 255)
WHERE duplicates.rowRank > 1;

UPDATE `payments` p
JOIN _thingly_duplicate_transaction_ids duplicates ON duplicates.id = p.`id`
SET p.`transactionId` = NULL
WHERE duplicates.rowRank > 1;

DROP TEMPORARY TABLE _thingly_duplicate_transaction_ids;
DROP TEMPORARY TABLE _thingly_latest_payment;

UPDATE `orders` o
JOIN `coupons` c ON UPPER(c.`code`) = UPPER(o.`couponCode`)
SET o.`couponId` = c.`id`
WHERE o.`couponCode` IS NOT NULL;

INSERT INTO `coupon_redemptions` (`id`, `couponId`, `orderId`, `code`, `discount`, `createdAt`)
SELECT CONCAT('legacy-redemption-', LEFT(SHA2(o.`id`, 256), 32)),
       o.`couponId`,
       o.`id`,
       COALESCE(o.`couponCode`, c.`code`),
       o.`discount`,
       o.`createdAt`
FROM `orders` o
LEFT JOIN `coupons` c ON c.`id` = o.`couponId`
WHERE o.`couponId` IS NOT NULL;

INSERT INTO `order_status_history` (`id`, `orderId`, `actorUserId`, `previousFulfillmentStatus`, `nextFulfillmentStatus`, `previousPaymentStatus`, `nextPaymentStatus`, `note`, `createdAt`)
SELECT CONCAT('legacy-history-', LEFT(SHA2(o.`id`, 256), 32)),
       o.`id`, NULL, NULL, o.`orderStatus`, NULL, o.`paymentStatus`,
       'Current status copied during schema normalization.',
       o.`createdAt`
FROM `orders` o;

UPDATE `products`
SET `dimensions` = LEFT(COALESCE(NULLIF(JSON_UNQUOTE(JSON_EXTRACT(`specifications`, '$.dimensions')), ''), 'Standard Studio Size'), 255),
    `badge` = NULLIF(LEFT(COALESCE(JSON_UNQUOTE(JSON_EXTRACT(`specifications`, '$.badge')), ''), 80), ''),
    `badgeMode` = CASE UPPER(COALESCE(JSON_UNQUOTE(JSON_EXTRACT(`specifications`, '$.badgeMode')), 'AUTO'))
                    WHEN 'MANUAL' THEN 'MANUAL'
                    WHEN 'NONE' THEN 'NONE'
                    ELSE 'AUTO'
                  END,
    `specifications` = CASE
      WHEN JSON_TYPE(`specifications`) = 'ARRAY' THEN `specifications`
      WHEN JSON_TYPE(JSON_EXTRACT(`specifications`, '$.specs')) = 'ARRAY' THEN JSON_EXTRACT(`specifications`, '$.specs')
      ELSE JSON_ARRAY()
    END;

INSERT INTO `review_media` (`id`, `reviewId`, `type`, `url`, `publicId`, `sortOrder`, `createdAt`)
SELECT CONCAT('legacy-review-media-', LEFT(SHA2(CONCAT(src.reviewId, ':', src.ordinal), 256), 32)),
       src.reviewId,
       CASE WHEN LOWER(src.mediaType) = 'video' THEN 'VIDEO' ELSE 'IMAGE' END,
       CASE WHEN src.mediaUrl LIKE '/src/assets/images/%'
            THEN REPLACE(src.mediaUrl, '/src/assets/images/', '/products/')
            ELSE src.mediaUrl END,
       NULL,
       src.ordinal - 1,
       src.createdAt
FROM (
  SELECT r.`id` AS reviewId, j.mediaType, j.mediaUrl, j.ordinal, r.`createdAt` AS createdAt
  FROM `reviews` r
  JOIN JSON_TABLE(r.`media`, '$[*]' COLUMNS (
    mediaType VARCHAR(32) PATH '$.type' NULL ON EMPTY NULL ON ERROR,
    mediaUrl VARCHAR(2048) PATH '$.url' NULL ON EMPTY NULL ON ERROR,
    ordinal FOR ORDINALITY
  )) j
  WHERE CHAR_LENGTH(j.mediaUrl) <= 512
    AND (j.mediaUrl LIKE 'https://%' OR j.mediaUrl LIKE '/src/assets/images/%' OR j.mediaUrl LIKE '/products/%')
) src;

-- Prototype review rows from the starter dataset are not real verified customer testimonials.
UPDATE `reviews`
SET `status` = 'PENDING', `verifiedPurchase` = 0, `featuredOnHome` = 0
WHERE `id` IN ('rev-1', 'rev-2', 'rev-3', 'rev-4', 'rev-5', 'rev-6');

-- Recalculate merchandising metrics from persisted, non-cancelled orders and approved reviews.
UPDATE `products` p
LEFT JOIN (
  SELECT oi.`productId`, SUM(oi.`quantity`) AS unitsSold
  FROM `order_items` oi
  JOIN `orders` o ON o.`id` = oi.`orderId`
  WHERE oi.`productId` IS NOT NULL AND o.`orderStatus` <> 'CANCELLED'
  GROUP BY oi.`productId`
) sales ON sales.`productId` = p.`id`
SET p.`salesCount` = COALESCE(sales.`unitsSold`, 0);

UPDATE `products` p
LEFT JOIN (
  SELECT r.`productId`, COUNT(*) AS reviewCount, AVG(r.`rating`) AS averageRating
  FROM `reviews` r
  WHERE r.`status` = 'APPROVED'
  GROUP BY r.`productId`
) approvedReviews ON approvedReviews.`productId` = p.`id`
SET p.`reviewCount` = COALESCE(approvedReviews.`reviewCount`, 0),
    p.`rating` = COALESCE(ROUND(approvedReviews.`averageRating`, 2), 0.00);

ALTER TABLE `payments` MODIFY `provider` ENUM('BKASH_SEND_MONEY', 'COD') NOT NULL;
ALTER TABLE `users` DROP COLUMN `passwordHash`;
ALTER TABLE `products` DROP COLUMN `imageMetadata`, DROP COLUMN `images`;
ALTER TABLE `orders` DROP COLUMN `bkashNumber`, DROP COLUMN `transactionId`;
ALTER TABLE `reviews` DROP COLUMN `media`;
ALTER TABLE `products` DROP INDEX `products_categoryId_idx`;
ALTER TABLE `orders` DROP INDEX `orders_userId_idx`;
ALTER TABLE `payments` DROP INDEX `payments_orderId_idx`;
ALTER TABLE `reviews` DROP INDEX `reviews_productId_idx`;
-- CreateIndex
CREATE UNIQUE INDEX `users_firebaseUid_key` ON `users`(`firebaseUid`);

-- CreateIndex
CREATE INDEX `products_status_salesCount_idx` ON `products`(`status`, `salesCount` DESC);

-- CreateIndex
CREATE INDEX `products_categoryId_status_idx` ON `products`(`categoryId`, `status`);

-- CreateIndex
CREATE INDEX `orders_userId_createdAt_idx` ON `orders`(`userId`, `createdAt` DESC);

-- CreateIndex
CREATE INDEX `orders_customerPhone_createdAt_idx` ON `orders`(`customerPhone`, `createdAt` DESC);

-- CreateIndex
CREATE INDEX `orders_orderStatus_createdAt_idx` ON `orders`(`orderStatus`, `createdAt` DESC);

-- CreateIndex
CREATE INDEX `order_items_variantId_idx` ON `order_items`(`variantId`);

-- CreateIndex
CREATE UNIQUE INDEX `payments_transactionId_key` ON `payments`(`transactionId`);

-- CreateIndex
CREATE INDEX `payments_orderId_createdAt_idx` ON `payments`(`orderId`, `createdAt` DESC);

-- CreateIndex
CREATE INDEX `coupons_active_expiryDate_idx` ON `coupons`(`active`, `expiryDate`);

-- CreateIndex
CREATE INDEX `reviews_productId_status_createdAt_idx` ON `reviews`(`productId`, `status`, `createdAt` DESC);

-- AddForeignKey
ALTER TABLE `product_variants` ADD CONSTRAINT `product_variants_productId_fkey` FOREIGN KEY (`productId`) REFERENCES `products`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `product_variants` ADD CONSTRAINT `product_variants_mediaId_fkey` FOREIGN KEY (`mediaId`) REFERENCES `product_media`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `product_media` ADD CONSTRAINT `product_media_productId_fkey` FOREIGN KEY (`productId`) REFERENCES `products`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `product_tags` ADD CONSTRAINT `product_tags_productId_fkey` FOREIGN KEY (`productId`) REFERENCES `products`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `product_tags` ADD CONSTRAINT `product_tags_tagId_fkey` FOREIGN KEY (`tagId`) REFERENCES `tags`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `orders` ADD CONSTRAINT `orders_couponId_fkey` FOREIGN KEY (`couponId`) REFERENCES `coupons`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `order_items` ADD CONSTRAINT `order_items_variantId_fkey` FOREIGN KEY (`variantId`) REFERENCES `product_variants`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `order_status_history` ADD CONSTRAINT `order_status_history_orderId_fkey` FOREIGN KEY (`orderId`) REFERENCES `orders`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `order_status_history` ADD CONSTRAINT `order_status_history_actorUserId_fkey` FOREIGN KEY (`actorUserId`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `coupon_redemptions` ADD CONSTRAINT `coupon_redemptions_couponId_fkey` FOREIGN KEY (`couponId`) REFERENCES `coupons`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `coupon_redemptions` ADD CONSTRAINT `coupon_redemptions_orderId_fkey` FOREIGN KEY (`orderId`) REFERENCES `orders`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `review_media` ADD CONSTRAINT `review_media_reviewId_fkey` FOREIGN KEY (`reviewId`) REFERENCES `reviews`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `audit_logs` ADD CONSTRAINT `audit_logs_actorUserId_fkey` FOREIGN KEY (`actorUserId`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE `addresses` ADD CONSTRAINT `addresses_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `products` ADD CONSTRAINT `products_categoryId_fkey` FOREIGN KEY (`categoryId`) REFERENCES `categories`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `orders` ADD CONSTRAINT `orders_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `order_items` ADD CONSTRAINT `order_items_orderId_fkey` FOREIGN KEY (`orderId`) REFERENCES `orders`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `order_items` ADD CONSTRAINT `order_items_productId_fkey` FOREIGN KEY (`productId`) REFERENCES `products`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `payments` ADD CONSTRAINT `payments_orderId_fkey` FOREIGN KEY (`orderId`) REFERENCES `orders`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `payments` ADD CONSTRAINT `payments_verifiedBy_fkey` FOREIGN KEY (`verifiedBy`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `reviews` ADD CONSTRAINT `reviews_productId_fkey` FOREIGN KEY (`productId`) REFERENCES `products`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `reviews` ADD CONSTRAINT `reviews_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `admin_permissions` ADD CONSTRAINT `admin_permissions_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
