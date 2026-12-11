-- CreateTable
CREATE TABLE `media_requests` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `url` TEXT NOT NULL,
    `platform` VARCHAR(200) NOT NULL,
    `title` VARCHAR(200) NOT NULL DEFAULT 'Media',
    `thumbnail` TEXT NULL,
    `media_type` VARCHAR(200) NOT NULL DEFAULT 'video',
    `status` VARCHAR(200) NOT NULL DEFAULT 'completed',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `media_formats` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `request_id` INTEGER NOT NULL,
    `label` VARCHAR(200) NOT NULL,
    `quality` VARCHAR(200) NOT NULL DEFAULT '',
    `download_url` TEXT NOT NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `media_formats` ADD CONSTRAINT `media_formats_request_id_fkey` FOREIGN KEY (`request_id`) REFERENCES `media_requests`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
