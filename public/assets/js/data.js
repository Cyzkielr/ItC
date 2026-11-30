window.STORE_DATA = {
  store: { name: "Tindahan", address: "[Barangay], [City / Municipality]", phone: "[0900 000 0000]", email: "[hello@yourstore.ph]", hours: "[Opening] – [Closing]", payment: ["Cash", "GCash", "Maya"] },
  categories: [
    ["snacks", "Snacks & Biscuits", "cookie"],
    ["beverages", "Soft Drinks & Beverages", "cup-soda"],
    ["noodles", "Instant Noodles", "soup"],
    ["canned", "Canned Goods", "package-open"],
    ["rice", "Rice & Basic Necessities", "wheat"],
    ["personal-care", "Toiletries & Personal Care", "bubbles"],
    ["household", "Household Essentials", "spray-can"],
    ["condiments", "Condiments & Seasonings", "flask-conical"],
    ["candies", "Candies & Sweets", "candy"]
  ],
  products: [
    ["p-chips", "Potato Chips", "Small pack", 18, "snacks", "snack-chips.webp", true],
    ["p-soda", "Soft Drink", "Glass bottle", 25, "beverages", "soft-drink.webp", true],
    ["p-noodles", "Instant Noodles", "1 pack", 16, "noodles", "instant-noodles.webp", true],
    ["p-canned", "Canned Sardines", "1 can", 28, "canned", "canned-goods.webp", true],
    ["p-rice", "Well-milled Rice", "Per kilo", 58, "rice", "rice.webp", true],
    ["p-soap", "Bath Soap", "1 bar", 22, "personal-care", "soap.webp", true],
    ["p-detergent", "Detergent Sachet", "1 sachet", 9, "household", "detergent.webp", true],
    ["p-soy", "Soy Sauce", "Small bottle", 12, "condiments", "soy-sauce.webp", true],
    ["p-candy", "Hard Candy", "Per piece", 1, "candies", "candies.webp", true]
  ].map(x => ({ id: x[0], name: x[1], unit: x[2], price: x[3], category: x[4], image: x[5], stock: x[6] }))
};