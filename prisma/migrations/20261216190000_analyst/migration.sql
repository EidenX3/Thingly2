CREATE TABLE `analyst_conversations` (
  `id` VARCHAR(191) NOT NULL, `ownerId` VARCHAR(191) NOT NULL, `title` VARCHAR(100) NOT NULL,
  `turns` JSON NOT NULL, `lease` VARCHAR(40) NULL, `busyUntil` DATETIME(3) NULL, `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`), INDEX `analyst_conversations_ownerId_updatedAt_idx` (`ownerId`,`updatedAt`),
  INDEX `analyst_conversations_updatedAt_idx` (`updatedAt`),
  CONSTRAINT `analyst_conversations_ownerId_fkey` FOREIGN KEY (`ownerId`) REFERENCES `users` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci ENGINE=InnoDB;

CREATE TABLE `analyst_usage` (
  `id` VARCHAR(191) NOT NULL, `model` VARCHAR(120) NOT NULL, `status` VARCHAR(20) NOT NULL,
  `inputTokens` INT NOT NULL DEFAULT 0, `outputTokens` INT NOT NULL DEFAULT 0, `estimatedUsd` DECIMAL(12,6) NULL,
  `reservedUsd` DECIMAL(12,6) NULL, `retryAt` DATETIME(3) NULL, `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`), INDEX `analyst_usage_createdAt_idx` (`createdAt`), INDEX `analyst_usage_status_retryAt_idx` (`status`,`retryAt`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci ENGINE=InnoDB;
