CREATE TABLE `business_export_jobs` (
  `id` VARCHAR(191) NOT NULL,
  `ownerId` VARCHAR(191) NOT NULL,
  `selection` JSON NOT NULL,
  `status` VARCHAR(20) NOT NULL DEFAULT 'QUEUED',
  `progress` INTEGER NOT NULL DEFAULT 0,
  `error` VARCHAR(500) NULL,
  `fileName` VARCHAR(191) NULL,
  `contentType` VARCHAR(100) NULL,
  `externalUrl` VARCHAR(512) NULL,
  `sizeBytes` INTEGER NULL,
  `lease` VARCHAR(40) NULL,
  `heartbeatAt` DATETIME(3) NULL,
  `expiresAt` DATETIME(3) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  INDEX `business_export_jobs_ownerId_createdAt_idx` (`ownerId`,`createdAt`),
  INDEX `business_export_jobs_status_createdAt_idx` (`status`,`createdAt`),
  INDEX `business_export_jobs_expiresAt_idx` (`expiresAt`),
  PRIMARY KEY (`id`),
  CONSTRAINT `business_export_jobs_ownerId_fkey` FOREIGN KEY (`ownerId`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci ENGINE=InnoDB;

CREATE TABLE `business_export_chunks` (
  `jobId` VARCHAR(191) NOT NULL,
  `ordinal` INTEGER NOT NULL,
  `content` MEDIUMBLOB NOT NULL,
  PRIMARY KEY (`jobId`,`ordinal`),
  CONSTRAINT `business_export_chunks_jobId_fkey` FOREIGN KEY (`jobId`) REFERENCES `business_export_jobs`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci ENGINE=InnoDB;
