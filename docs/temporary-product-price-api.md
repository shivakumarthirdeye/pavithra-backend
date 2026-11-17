# Temporary product price cleanup

`POST /api/admin/products/truncate-prices` removes the decimal portion of every
numeric saved `pricing.finalSalePrice.value`, across all product statuses.
For example, `34545.45` and `34545.99` both become `34545`.

This temporary endpoint intentionally requires no authentication, headers, or
request body. It updates the database configured by the running backend.
It leaves integers, missing/null/nonnumeric prices, other pricing fields, and
historical orders unchanged. Changed products receive a new `updatedAt` timestamp.

The website calculates its product prices separately from this saved value, using
gold rates, charges, GST, and discounts. The shared backend calculation now
truncates the final total and discounted selling price to whole rupees, after all
calculations. The frontend displays integer INR amounts without `.00` and
normalizes old recently viewed prices. Foreign-currency prices and fractional
amounts such as advance payments retain their decimals.

Deploy/restart the updated backend and deploy the rebuilt frontend, then refresh
the website to apply the calculation and display changes. No additional database
migration or repeat call to this temporary API is needed for those changes.

## Use in Postman

1. Start the updated backend with `npm start`.
2. Create a **POST** request to
   `http://localhost:4000/api/admin/products/truncate-prices`.
3. Set **Authorization** to **No Auth**.
4. Set **Body** to **none**, then click **Send**.
5. Read `data.modifiedCount` to see how many products changed.

For a deployed backend, deploy these changes first and replace
`http://localhost:4000` with that backend's address. If you configured a different
local `PORT`, use that port instead.

Example HTTP 200 response (counts depend on your data):

```json
{
  "success": true,
  "data": {
    "message": "Product prices truncated successfully",
    "matchedCount": 120,
    "modifiedCount": 120
  }
}
```

Repeating the request is safe. Once all saved prices are integers, both counts
are `0`. A database failure returns HTTP 500 using the usual error response;
the request can be retried because already truncated prices are skipped.

## Remove after use

After confirming the cleanup, remove the temporary route and its
`truncateProductPrices` import from `routes/adminRoutes.js`, and remove the
`truncateProductPrices` handler from
`controller/adminController/productController.js`, then redeploy or restart the
backend.
