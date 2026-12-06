# Database Design

The schema defines users, customers, categories, products, inventory, orders, transactions, transaction_items, inventory_reservations, payments, stock_movements, order_status_history, and store_settings.

Orders represent pickup fulfillment; transactions represent the financial sale. POS transactions can exist without an online order. Product name, SKU, and price snapshots preserve historical transaction details. Inventory reservation and stock deduction must be coordinated inside backend database transactions.
