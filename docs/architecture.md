# Architecture

`public/` contains browser-delivered HTML, CSS, JavaScript, and images. PHP is not mixed into HTML files.

`backend/` contains PHP configuration and API code. Browser pages will call the API through Fetch. Database credentials and PHP configuration stay outside the public document root.

`database/` contains schema and seed SQL. `docs/` contains project documentation.

The frontend can be opened as a static preview without PHP/MySQL. Dynamic server-backed features will be unavailable in that mode. Demo cart interactions use browser localStorage only.
