# Backend scaffold

PHP is kept outside `public/`. Public HTML pages call API routes using JavaScript Fetch when the backend is implemented.

- `config/database.php`: environment-based DB settings.
- `config/connection.php`: PDO connection factory.
- `api/`: route groups for the planned API.
- `middleware/`: authentication, authorization, CSRF, and request handling.
- `services/`: business transactions and inventory rules.
- `models/`: persistence layer.
- `utilities/`: shared helpers.

This package deliberately does not claim that order processing, POS, inventory, or payment verification is already implemented. Those workflows require transactional service logic, validation, authorization, and integration tests.
