CREATE DATABASE IF NOT EXISTS sli_benshii
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE sli_benshii;

CREATE TABLE IF NOT EXISTS products (
  id VARCHAR(64) NOT NULL PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  price DECIMAL(12, 2) NOT NULL DEFAULT 0,
  stock INT NOT NULL DEFAULT 0,
  tag VARCHAR(64) NOT NULL DEFAULT 'DROP',
  photo_url TEXT NULL,
  source_name VARCHAR(255) NULL,
  full_description TEXT NULL,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_products_sort (sort_order DESC)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS product_photos (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  product_id VARCHAR(64) NOT NULL,
  url TEXT NOT NULL,
  position INT NOT NULL DEFAULT 0,
  CONSTRAINT fk_product_photos_product
    FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE CASCADE,
  INDEX idx_product_photos_product (product_id, position)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS product_sizes (
  product_id VARCHAR(64) NOT NULL,
  size VARCHAR(32) NOT NULL,
  position INT NOT NULL DEFAULT 0,
  PRIMARY KEY (product_id, size),
  CONSTRAINT fk_product_sizes_product
    FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS league_broadcasts (
  id VARCHAR(64) NOT NULL PRIMARY KEY,
  episode_title VARCHAR(255) NOT NULL,
  description TEXT NULL,
  video_url TEXT NULL,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_league_sort (sort_order DESC)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS league_products (
  id VARCHAR(64) NOT NULL PRIMARY KEY,
  broadcast_id VARCHAR(64) NOT NULL,
  name VARCHAR(255) NULL,
  description TEXT NULL,
  price DECIMAL(12, 2) NOT NULL DEFAULT 0,
  tag VARCHAR(64) NOT NULL DEFAULT 'SPECIAL',
  photo_url TEXT NULL,
  CONSTRAINT fk_league_products_broadcast
    FOREIGN KEY (broadcast_id) REFERENCES league_broadcasts (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS orders (
  id VARCHAR(64) NOT NULL PRIMARY KEY,
  customer_name VARCHAR(255) NOT NULL,
  email VARCHAR(255) NOT NULL,
  phone VARCHAR(32) NOT NULL,
  address TEXT NOT NULL,
  billing_address TEXT NOT NULL,
  payment_reference VARCHAR(255) NOT NULL,
  payment_screenshot LONGTEXT NULL,
  payment_screenshot_mime VARCHAR(64) NULL,
  message TEXT NULL,
  total DECIMAL(12, 2) NOT NULL DEFAULT 0,
  status VARCHAR(64) NOT NULL DEFAULT 'payment pending',
  created_at VARCHAR(64) NOT NULL,
  sort_order INT NOT NULL DEFAULT 0,
  INDEX idx_orders_sort (sort_order DESC)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS order_items (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  order_id VARCHAR(64) NOT NULL,
  product_id VARCHAR(64) NOT NULL,
  name VARCHAR(255) NOT NULL,
  size VARCHAR(32) NULL,
  price DECIMAL(12, 2) NOT NULL DEFAULT 0,
  qty INT NOT NULL DEFAULT 1,
  CONSTRAINT fk_order_items_order
    FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE CASCADE,
  INDEX idx_order_items_order (order_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS settings (
  id TINYINT UNSIGNED NOT NULL PRIMARY KEY,
  site_offline TINYINT(1) NOT NULL DEFAULT 0,
  store_offline TINYINT(1) NOT NULL DEFAULT 0,
  league_offline TINYINT(1) NOT NULL DEFAULT 0,
  reopening_at VARCHAR(64) NOT NULL DEFAULT '',
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS reopening_subscribers (
  email VARCHAR(255) NOT NULL PRIMARY KEY,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO settings (id) VALUES (1);

INSERT IGNORE INTO products (id, name, price, stock, tag, photo_url, source_name, sort_order) VALUES
  ('product-1797972617750', 'slii suits', 21234, 23, 'DROP', '/uploads/products/product-1797972617738-90155.jpeg', 'download (6).jpeg', 2),
  ('product-1797877275018', 'shii', 23000, 12, 'DROP', '/uploads/products/product-1797877274993-82142.jpg', '3Q1A9612.jpg', 1);

INSERT IGNORE INTO product_photos (product_id, url, position) VALUES
  ('product-1797972617750', '/uploads/products/product-1797972617738-90155.jpeg', 0),
  ('product-1797877275018', '/uploads/products/product-1797877274993-82142.jpg', 0);

INSERT IGNORE INTO product_sizes (product_id, size, position) VALUES
  ('product-1797972617750', 'M', 0),
  ('product-1797972617750', 'L', 1),
  ('product-1797972617750', 'XL', 2),
  ('product-1797877275018', 'S', 0),
  ('product-1797877275018', 'M', 1);
