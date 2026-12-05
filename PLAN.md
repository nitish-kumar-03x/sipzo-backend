# SIPZO
**VERSION 1.0**




## Goal
Keep only the features required for a complete first version:
1. Customer and staff authentication.
2. Public menu browsing.
3. Staff product and category management.
4. Customer cart.
5. Customer order placement and order history.
6. Staff order processing.
7. Basic inventory management.
8. Health and readiness checks.




## Roles
## - Customer
## - Staff
Staff accounts are created only through a trusted seed/setup process.
Public registration must always create a CUSTOMER account.





## Api-Wide Conventions
Base URL:
  /api/v1
Content type:
  Content-Type: application/json
Authentication:
  Authorization: Bearer <accessToken>
All timestamps:
  ISO 8601 UTC, for example 2026-12-05T10:30:00.000Z
Money:
  Use decimal-safe database storage (DECIMAL), not floating-point
  arithmetic. API examples show amounts as numbers in the shop's
  configured currency. Configure one currency for this version (INR).
Pagination:
  page defaults to 1; limit defaults to 20; maximum limit is 100.
  List response includes page, limit, total, and totalPages.
Input rules:
- Reject unknown fields where practical.
- Validate params, query strings, and request bodies.
- Never trust a client-supplied role, price, subtotal, tax, total,
  inventory quantity, order status, or payment status.
- Razorpay secrets must remain server-side and must never be returned
  to the client or committed to source control.
- Treat Razorpay webhooks as untrusted until their signature is verified.
- Calculate all prices and totals on the server.
- Use a request ID for every request.
- Do not return stack traces, SQL errors, secrets, or password hashes.
- Use centralized error handling and structured server-side logs.
- Rate-limit registration, login, and refresh endpoints.
## 3. Standard Response Format
## Success Response
All successful API responses use this envelope:
{
  "success": true,
  "message": "Request completed successfully",
  "data": {},
  "meta": {
    "requestId": "req_01HXYZ"
  }
}
For paginated lists, include pagination inside meta:
{
  "success": true,
  "message": "Products fetched successfully",
  "data": [],
  "meta": {
    "requestId": "req_01HXYZ",
    "pagination": {
      "page": 1,
      "limit": 20,
      "total": 42,
      "totalPages": 3
    }
  }
}
## Error Response
All API errors use this envelope:
{
  "success": false,
  "message": "Validation failed",
  "error": {
    "code": "VALIDATION_ERROR",
    "details": [
      {
        "field": "email",
        "message": "A valid email address is required"
      }
    ]
  },
  "meta": {
    "requestId": "req_01HXYZ"
  }
}
Common HTTP status codes:
- 400 BAD_REQUEST: malformed request or invalid business operation.
- 401 UNAUTHORIZED: missing, invalid, or expired access token.
- 403 FORBIDDEN: authenticated user lacks permission.
- 404 NOT_FOUND: requested resource does not exist or is not accessible.
- 409 CONFLICT: duplicate email, conflicting state, or duplicate request.
- 422 UNPROCESSABLE_ENTITY: valid JSON but invalid field/business data.
- 429 TOO_MANY_REQUESTS: rate limit exceeded.
- 500 INTERNAL_SERVER_ERROR: unexpected server error.
Common error codes:
## - Validation_Error
## - Invalid_Credentials
## - Token_Expired
## - Token_Invalid
## - Forbidden
## - Resource_Not_Found
## - Email_Already_Exists
## - Invalid_Order_Status
## - Insufficient_Stock
## - Idempotency_Key_Reused
## - Rate_Limit_Exceeded
## - Internal_Error
Do not reveal whether an email exists during login. Use the same
INVALID_CREDENTIALS response for an unknown email and a wrong password.





## Api Endpoints
## A. Authentication And Profile
#### 1) POST /auth/register
Access: PUBLIC
Purpose: Create a customer account.
Request body:
{
  "name": "Asha Sharma",
  "email": "asha@example.com",
  "password": "StrongPassword@123"
}
Validation:
- name: required, 2-80 characters.
- email: required, valid email, normalized to lowercase.
- password: required; minimum 8 characters and configured strength rules.
- Ignore or reject any role field. The server assigns CUSTOMER.
- Reject duplicate email with 409 EMAIL_ALREADY_EXISTS.
- Hash password using Argon2id or bcrypt.
- Never return password or passwordHash.
Success: 201 Created
{
  "success": true,
  "message": "Account created successfully",
  "data": {
    "user": {
      "id": "usr_123",
      "name": "Asha Sharma",
      "email": "asha@example.com",
      "role": "CUSTOMER",
      "createdAt": "2026-12-05T10:30:00.000Z"
    }
  },
  "meta": { "requestId": "req_01HXYZ" }
}
#### 2) POST /auth/login
Access: PUBLIC
Purpose: Authenticate a customer or staff account.
Request body:
{
  "email": "asha@example.com",
  "password": "StrongPassword@123"
}
Success: 200 OK
{
  "success": true,
  "message": "Login successful",
  "data": {
    "accessToken": "<jwt-access-token>",
    "refreshToken": "<opaque-refresh-token>",
    "tokenType": "Bearer",
    "expiresIn": 900,
    "user": {
      "id": "usr_123",
      "name": "Asha Sharma",
      "email": "asha@example.com",
      "role": "CUSTOMER"
    }
  },
  "meta": { "requestId": "req_01HXYZ" }
}
Rules:
- Apply rate limits by IP and account identifier.
- Invalid email and invalid password return the same 401 response.
- Never log passwords or tokens.
- Store only a hash of the refresh token in the database.
- Access token lifetime: 15 minutes (configurable).
- Refresh token lifetime: e.g. 7 days (configurable).
#### 3) POST /auth/refresh
Access: PUBLIC; requires a valid refresh token in body.
Request body:
{
  "refreshToken": "<opaque-refresh-token>"
}
Success: 200 OK
{
  "success": true,
  "message": "Token refreshed successfully",
  "data": {
    "accessToken": "<new-jwt-access-token>",
    "refreshToken": "<new-opaque-refresh-token>",
    "tokenType": "Bearer",
    "expiresIn": 900
  },
  "meta": { "requestId": "req_01HXYZ" }
}
Rules:
- Rotate the refresh token on every successful refresh.
- Store only its hash.
- Reuse of a previously rotated/revoked token revokes the related
  token family/session and requires login again.
- Reject expired, revoked, or unknown refresh tokens.
#### 4) POST /auth/logout
Access: CUSTOMER, STAFF
Purpose: Revoke the current refresh session.
Request body:
{
  "refreshToken": "<opaque-refresh-token>"
}
Success: 200 OK
{
  "success": true,
  "message": "Logged out successfully",
  "data": null,
  "meta": { "requestId": "req_01HXYZ" }
}
#### 5) GET /users/me
Access: CUSTOMER, STAFF
Purpose: Get the authenticated user's profile.
Success: 200 OK
{
  "success": true,
  "message": "Profile fetched successfully",
  "data": {
    "id": "usr_123",
    "name": "Asha Sharma",
    "email": "asha@example.com",
    "role": "CUSTOMER",
    "createdAt": "2026-12-05T10:30:00.000Z"
  },
  "meta": { "requestId": "req_01HXYZ" }
}
#### 6) PATCH /users/me
Access: CUSTOMER, STAFF
Purpose: Update allowed profile fields.
Request body:
{
  "name": "Asha S."
}
Success: 200 OK
{
  "success": true,
  "message": "Profile updated successfully",
  "data": {
    "id": "usr_123",
    "name": "Asha S.",
    "email": "asha@example.com",
    "role": "CUSTOMER"
  },
  "meta": { "requestId": "req_01HXYZ" }
}
Rules:
- Only name is editable in this version.
- Reject role, email, permissions, and account status fields.
#### 7) PATCH /users/me/password
Access: CUSTOMER, STAFF
Purpose: Change password.
Request body:
{
  "currentPassword": "OldPassword@123",
  "newPassword": "NewPassword@456"
}
Success: 200 OK
{
  "success": true,
  "message": "Password changed successfully. Please log in again.",
  "data": null,
  "meta": { "requestId": "req_01HXYZ" }
}
Rules:
- Verify current password.
- Hash new password.
- Revoke all refresh sessions for the user.
- Require login again.
## B. Menu And Staff Product Management
#### 8) GET /menu
Access: PUBLIC
Purpose: List active categories and available products.
Query parameters:
- categoryId (optional)
- search (optional)
- page (optional, default 1)
- limit (optional, default 20, max 100)
Example:
GET /api/v1/menu?categoryId=cat_1&search=latte&page=1&limit=20
Success: 200 OK
{
  "success": true,
  "message": "Menu fetched successfully",
  "data": {
    "categories": [
      { "id": "cat_1", "name": "Coffee" }
    ],
    "products": [
      {
        "id": "prd_1",
        "categoryId": "cat_1",
        "name": "Latte",
        "description": "Espresso with milk",
        "basePrice": 150.00,
        "imageUrl": null,
        "isAvailable": true,
        "options": [
          {
            "id": "opt_1",
            "group": "SIZE",
            "name": "Large",
            "additionalPrice": 30.00
          }
        ]
      }
    ]
  },
  "meta": {
    "requestId": "req_01HXYZ",
    "pagination": {
      "page": 1,
      "limit": 20,
      "total": 1,
      "totalPages": 1
    }
  }
}
Rules:
- Public menu returns active categories and active products only.
- Do not expose internal inventory or staff-only fields.
#### 9) GET /menu/products/:productId
Access: PUBLIC
Purpose: Get one active product and its available options.
Success: 200 OK
{
  "success": true,
  "message": "Product fetched successfully",
  "data": {
    "id": "prd_1",
    "categoryId": "cat_1",
    "name": "Latte",
    "description": "Espresso with milk",
    "basePrice": 150.00,
    "isAvailable": true,
    "options": [
      {
        "id": "opt_1",
        "group": "SIZE",
        "name": "Large",
        "additionalPrice": 30.00
      }
    ]
  },
  "meta": { "requestId": "req_01HXYZ" }
}
#### 10) POST /staff/categories
Access: STAFF
Purpose: Create a menu category.
Request body:
{
  "name": "Coffee"
}
Success: 201 Created
{
  "success": true,
  "message": "Category created successfully",
  "data": {
    "id": "cat_1",
    "name": "Coffee",
    "isActive": true
  },
  "meta": { "requestId": "req_01HXYZ" }
}
Rules:
- Category name is required and unique (case-insensitive).
- Do not allow an empty name.
#### 11) POST /staff/menu/products
Access: STAFF
Purpose: Create a product with its customization options.
Request body:
{
  "categoryId": "cat_1",
  "name": "Latte",
  "description": "Espresso with milk",
  "basePrice": 150.00,
  "imageUrl": null,
  "options": [
    {
      "group": "SIZE",
      "name": "Large",
      "additionalPrice": 30.00
    },
    {
      "group": "MILK",
      "name": "Oat milk",
      "additionalPrice": 25.00
    },
    {
      "group": "EXTRA",
      "name": "Extra shot",
      "additionalPrice": 40.00
    }
  ]
}
Success: 201 Created
{
  "success": true,
  "message": "Product created successfully",
  "data": {
    "id": "prd_1",
    "categoryId": "cat_1",
    "name": "Latte",
    "description": "Espresso with milk",
    "basePrice": 150.00,
    "imageUrl": null,
    "isAvailable": true,
    "isActive": true,
    "options": [
      {
        "id": "opt_1",
        "group": "SIZE",
        "name": "Large",
        "additionalPrice": 30.00,
        "isAvailable": true
      }
    ]
  },
  "meta": { "requestId": "req_01HXYZ" }
}
Rules:
- categoryId must reference an active category.
- basePrice and additionalPrice must be non-negative.
- Supported option groups: SIZE, MILK, EXTRA.
- Create product and options in one database transaction.
#### 12) PATCH /staff/menu/products/:productId
Access: STAFF
Purpose: Update product details, price, availability, or options.
Request body example:
{
  "name": "Iced Latte",
  "basePrice": 160.00,
  "isAvailable": true
}
Success: 200 OK
{
  "success": true,
  "message": "Product updated successfully",
  "data": {
    "id": "prd_1",
    "name": "Iced Latte",
    "basePrice": 160.00,
    "isAvailable": true
  },
  "meta": { "requestId": "req_01HXYZ" }
}
Rules:
- All fields are optional, but at least one valid field is required.
- Do not physically delete products referenced by historical orders.
- Deactivate products instead of deleting them.
- Price updates must not change historical order totals.
- Option updates must validate ownership by product.
## C. Customer Cart
#### 13) GET /cart
Access: CUSTOMER
Purpose: Get the authenticated customer's cart.
Success: 200 OK
{
  "success": true,
  "message": "Cart fetched successfully",
  "data": {
    "id": "cart_1",
    "items": [
      {
        "cartItemId": "ci_1",
        "productId": "prd_1",
        "productName": "Latte",
        "quantity": 2,
        "selectedOptions": [
          {
            "optionId": "opt_1",
            "name": "Large",
            "additionalPrice": 30.00
          }
        ],
        "unitPrice": 180.00,
        "lineTotal": 360.00
      }
    ],
    "subtotal": 360.00,
    "tax": 0.00,
    "total": 360.00
  },
  "meta": { "requestId": "req_01HXYZ" }
}
#### 14) PUT /cart
Access: CUSTOMER
Purpose: Replace the customer's entire cart in one atomic operation.
Request body:
{
  "items": [
    {
      "productId": "prd_1",
      "quantity": 2,
      "optionIds": ["opt_1", "opt_2"]
    }
  ]
}
Success: 200 OK
{
  "success": true,
  "message": "Cart updated successfully",
  "data": {
    "id": "cart_1",
    "items": [
      {
        "cartItemId": "ci_1",
        "productId": "prd_1",
        "productName": "Latte",
        "quantity": 2,
        "selectedOptions": [
          { "optionId": "opt_1", "name": "Large", "additionalPrice": 30.00 }
        ],
        "unitPrice": 180.00,
        "lineTotal": 360.00
      }
    ],
    "subtotal": 360.00,
    "tax": 0.00,
    "total": 360.00
  },
  "meta": { "requestId": "req_01HXYZ" }
}
Validation and rules:
- items is required and must be an array; an empty array clears the cart.
- quantity must be an integer from 1 to 20.
- Product must exist, be active, and be available.
- Every option must exist, be available, and belong to that product.
- Reject duplicate/invalid option combinations.
- Server calculates all prices and totals.
- Client must not send unitPrice, subtotal, tax, discount, or total.
- Replace the cart in a transaction. Invalid input leaves the old cart unchanged.
- This endpoint replaces the whole cart; it does not append items.
#### 15) DELETE /cart
Access: CUSTOMER
Purpose: Clear the authenticated customer's cart.
Success: 200 OK
{
  "success": true,
  "message": "Cart cleared successfully",
  "data": null,
  "meta": { "requestId": "req_01HXYZ" }
}
## D. Orders
#### 16) POST /orders
Access: CUSTOMER
Purpose: Place an order using the current cart.
Headers:
  Idempotency-Key: <unique-client-generated-key>
Request body:
{
  "paymentMethod": "RAZORPAY"
}
Allowed values: CASH, RAZORPAY.
For CASH, the server sets paymentStatus to UNPAID.
For RAZORPAY, the server sets paymentStatus to PENDING. The customer
then creates a Razorpay payment session using the payment endpoint.
Never accept paymentStatus from the customer.
Success: 201 Created
{
  "success": true,
  "message": "Order placed successfully",
  "data": {
    "id": "ord_1",
    "orderNumber": "SIP-2026-00001",
    "status": "PLACED",
    "paymentMethod": "RAZORPAY",
    "paymentStatus": "PENDING",
    "items": [
      {
        "productName": "Latte",
        "options": ["Large"],
        "unitPrice": 180.00,
        "quantity": 2,
        "lineTotal": 360.00
      }
    ],
    "subtotal": 360.00,
    "tax": 0.00,
    "total": 360.00,
    "createdAt": "2026-12-05T10:30:00.000Z"
  },
  "meta": { "requestId": "req_01HXYZ" }
}
Rules:
- Cart must contain at least one item.
- Revalidate product/option availability and prices at checkout.
- Calculate subtotal, tax, and total on the server.
- Use a database transaction to create order and order items.
- Save immutable product name, option, unit price, quantity, and total
  snapshots so later menu changes do not alter old orders.
- If inventory tracking is enabled for an item, reserve/deduct stock
  atomically in the same transaction.
- Clear cart only after successful order creation.
- Idempotency key is required. Same user + same key + same request
  returns the original order; same key with a different request returns
## 409 Idempotency_Key_Reused.
- Never trust client-supplied order status, payment status, or totals.
#### 17) POST /orders/:orderId/payment
Access: CUSTOMER (must own the order)
Purpose: Create a Razorpay payment order for an existing application order.

Request body:
{
  "provider": "RAZORPAY"
}

Success: 201 Created
{
  "success": true,
  "message": "Payment session created successfully",
  "data": {
    "paymentId": "payrec_123",
    "provider": "RAZORPAY",
    "providerOrderId": "order_razorpay_123",
    "amount": 360.00,
    "currency": "INR",
    "keyId": "<razorpay-public-key-id>",
    "status": "PENDING"
  },
  "meta": { "requestId": "req_01HXYZ" }
}

Rules:
- The order must belong to the authenticated customer.
- The order must use RAZORPAY and must not already be paid.
- Read amount and currency from the stored application order; never
  accept an amount from the request.
- Create the Razorpay order on the backend using server-side credentials.
- Store the provider order ID and internal payment record.
- Reuse an active pending payment session on safe retries.
- Return the public key ID only, never the Razorpay secret.
- Make payment-session creation idempotent.

#### 18) POST /payments/razorpay/verify
Access: CUSTOMER (must own the related order)
Purpose: Verify the checkout callback signature.

Request body:
{
  "orderId": "ord_1",
  "razorpayOrderId": "order_razorpay_123",
  "razorpayPaymentId": "pay_razorpay_123",
  "razorpaySignature": "<razorpay-signature>"
}

Success: 200 OK
{
  "success": true,
  "message": "Payment verification accepted",
  "data": {
    "paymentId": "payrec_123",
    "orderId": "ord_1",
    "status": "PROCESSING"
  },
  "meta": { "requestId": "req_01HXYZ" }
}

Rules:
- Verify the HMAC signature on the backend using the Razorpay secret.
- Confirm the Razorpay order ID matches the stored payment record.
- Confirm the payment belongs to the authenticated customer's order.
- Do not mark the order paid based only on frontend success.
- Make verification idempotent and enqueue reconciliation.

#### 19) POST /webhooks/razorpay
Access: PUBLIC endpoint; authenticated by Razorpay webhook signature
Purpose: Receive authoritative payment events from Razorpay.

Header:
  X-Razorpay-Signature: <webhook-signature>

Request body (simplified provider event):
{
  "event": "payment.captured",
  "payload": {
    "payment": {
      "entity": {
        "id": "pay_razorpay_123",
        "order_id": "order_razorpay_123",
        "status": "captured",
        "amount": 36000,
        "currency": "INR"
      }
    }
  }
}

Success: 200 OK
{
  "success": true,
  "message": "Webhook received",
  "data": { "accepted": true },
  "meta": { "requestId": "req_01HXYZ" }
}

Rules:
- Verify the signature against the exact raw request body before parsing.
- Store the provider event ID with a unique constraint to prevent replay.
- Acknowledge valid events quickly and enqueue processing in BullMQ.
- Process captured/failed events idempotently.
- Update payment and order in a database transaction.
- Never trust a browser redirect as proof of payment.
- Never let a webhook update an unrelated order.

#### 20) GET /orders/:orderId/payment
Access: CUSTOMER (must own the order)
Purpose: Get payment status for an order.

Success: 200 OK
{
  "success": true,
  "message": "Payment status fetched successfully",
  "data": {
    "orderId": "ord_1",
    "paymentId": "payrec_123",
    "provider": "RAZORPAY",
    "amount": 360.00,
    "currency": "INR",
    "status": "CAPTURED",
    "paidAt": "2026-12-05T10:45:00.000Z"
  },
  "meta": { "requestId": "req_01HXYZ" }
}

#### 21) POST /staff/orders/:orderId/cash-payment
Access: STAFF
Purpose: Record collection of cash for a CASH order.

Request body:
{
  "amountReceived": 360.00
}

Success: 200 OK
{
  "success": true,
  "message": "Cash payment recorded successfully",
  "data": {
    "orderId": "ord_1",
    "paymentMethod": "CASH",
    "paymentStatus": "PAID",
    "amountReceived": 360.00,
    "recordedBy": "staff_1",
    "paidAt": "2026-12-05T10:50:00.000Z"
  },
  "meta": { "requestId": "req_01HXYZ" }
}

Rules:
- Only CASH orders may use this endpoint.
- Amount must exactly match the outstanding amount in this version.
- Record staff actor and timestamp.
- Repeated calls must not record the same payment twice.
- Never use this endpoint to mark Razorpay orders as paid.

#### 22) GET /orders
Access: CUSTOMER
Purpose: List only the authenticated customer's orders.
Query parameters:
- status (optional)
- page (optional)
- limit (optional)
Success: 200 OK
{
  "success": true,
  "message": "Orders fetched successfully",
  "data": [
    {
      "id": "ord_1",
      "orderNumber": "SIP-2026-00001",
      "status": "PLACED",
      "total": 360.00,
      "paymentMethod": "CASH",
      "paymentStatus": "UNPAID",
      "createdAt": "2026-12-05T10:30:00.000Z"
    }
  ],
  "meta": {
    "requestId": "req_01HXYZ",
    "pagination": {
      "page": 1,
      "limit": 20,
      "total": 1,
      "totalPages": 1
    }
  }
}
#### 23) GET /orders/:orderId
Access: CUSTOMER
Purpose: Get details of the customer's own order.
Success: 200 OK
Uses the same order object structure returned by POST /orders.
Rules:
- Query by both orderId and authenticated userId.
- Return 404 if the order does not exist or belongs to another customer.
- Never reveal another customer's order.
#### 24) POST /orders/:orderId/cancel
Access: CUSTOMER
Purpose: Cancel own order while it is still PLACED.
Request body:
{
  "reason": "Placed by mistake"
}
Success: 200 OK
{
  "success": true,
  "message": "Order cancelled successfully",
  "data": {
    "id": "ord_1",
    "orderNumber": "SIP-2026-00001",
    "status": "CANCELLED",
    "cancellationReason": "Placed by mistake",
    "cancelledAt": "2026-12-05T10:35:00.000Z"
  },
  "meta": { "requestId": "req_01HXYZ" }
}
Rules:
- Customer can cancel only their own order.
- Cancellation is allowed only when status is PLACED.
- Reject cancellation after staff accepts the order with 409 INVALID_ORDER_STATUS.
- Restore reserved stock safely in the same transaction, if stock was reserved.
- Record cancellation reason, actor, and timestamp.
#### 25) GET /staff/orders
Access: STAFF
Purpose: List all shop orders for staff processing.
Query parameters:
- status (optional)
- fromDate (optional ISO date)
- toDate (optional ISO date)
- page (optional)
- limit (optional)
Success: 200 OK
Uses a paginated list of order summary objects.
#### 26) GET /staff/orders/:orderId
Access: STAFF
Purpose: Get full order details needed to prepare/fulfil it.
Success: 200 OK
Returns the full order object, including customer display name and
order item snapshots. Do not expose password, token, or unrelated
personal data.
#### 27) PATCH /staff/orders/:orderId/status
Access: STAFF
Purpose: Move an order to its next valid state.
Request body:
{
  "status": "ACCEPTED"
}
Allowed transitions:
## Placed -> Accepted
## Accepted -> Preparing
## Preparing -> Ready
## Ready -> Completed
## Placed -> Cancelled
Success: 200 OK
{
  "success": true,
  "message": "Order status updated successfully",
  "data": {
    "id": "ord_1",
    "orderNumber": "SIP-2026-00001",
    "status": "ACCEPTED",
    "updatedAt": "2026-12-05T10:40:00.000Z"
  },
  "meta": { "requestId": "req_01HXYZ" }
}
Rules:
- Reject every transition not listed above.
- Customer cannot call this endpoint.
- Record staff user ID and timestamp for each status change.
- Use a transaction and optimistic locking/version check to prevent
  concurrent staff updates from overwriting each other.
- Do not allow the client to update totals or payment status here.
## E. Basic Inventory
Inventory is kept intentionally simple for the first version. It tracks
stock quantities for ingredients/items. Recipe-level automatic
ingredient consumption is not included yet.
#### 28) GET /staff/inventory
Access: STAFF
Purpose: List inventory items.
Query parameters:
- search (optional)
- lowStockOnly (optional boolean)
- page (optional)
- limit (optional)
Success: 200 OK
{
  "success": true,
  "message": "Inventory fetched successfully",
  "data": [
    {
      "id": "inv_1",
      "name": "Whole milk",
      "unit": "ML",
      "quantity": 10000,
      "lowStockThreshold": 2000,
      "isLowStock": false
    }
  ],
  "meta": {
    "requestId": "req_01HXYZ",
    "pagination": {
      "page": 1,
      "limit": 20,
      "total": 1,
      "totalPages": 1
    }
  }
}
#### 29) POST /staff/inventory
Access: STAFF
Purpose: Create an inventory item.
Request body:
{
  "name": "Whole milk",
  "unit": "ML",
  "quantity": 10000,
  "lowStockThreshold": 2000
}
Success: 201 Created
{
  "success": true,
  "message": "Inventory item created successfully",
  "data": {
    "id": "inv_1",
    "name": "Whole milk",
    "unit": "ML",
    "quantity": 10000,
    "lowStockThreshold": 2000,
    "isLowStock": false
  },
  "meta": { "requestId": "req_01HXYZ" }
}
Validation:
- name is required and unique.
- unit must be one of ML, L, G, KG, PCS.
- quantity and lowStockThreshold must be non-negative numbers.
- Do not accept negative stock.
#### 30) POST /staff/inventory/:itemId/adjustments
Access: STAFF
Purpose: Add or remove stock with an auditable adjustment record.
Request body:
{
  "type": "ADD",
  "quantity": 500,
  "reason": "New stock received"
}
Allowed type: ADD or REMOVE.
Success: 201 Created
{
  "success": true,
  "message": "Inventory adjusted successfully",
  "data": {
    "inventoryItemId": "inv_1",
    "quantityBefore": 10000,
    "quantityChanged": 500,
    "quantityAfter": 10500,
    "type": "ADD",
    "reason": "New stock received",
    "adjustedBy": "staff_1",
    "createdAt": "2026-12-05T10:45:00.000Z"
  },
  "meta": { "requestId": "req_01HXYZ" }
}
Rules:
- quantity must be a positive number.
- REMOVE must not make stock negative.
- Use atomic database updates/transactions.
- Record staff actor, reason, before/after quantity, and timestamp.
- Never expose a generic endpoint that overwrites quantity without
  an adjustment record.
## F. Health And Readiness
#### 31) GET /health
Access: PUBLIC
Purpose: Liveness check. Confirms the Node process is running.
Success: 200 OK
{
  "success": true,
  "message": "Service is alive",
  "data": { "status": "UP" },
  "meta": { "requestId": "req_01HXYZ" }
}
#### 32) GET /ready
Access: PUBLIC or infrastructure-restricted
Purpose: Check whether the service can handle requests, including
database connectivity.
Success: 200 OK
{
  "success": true,
  "message": "Service is ready",
  "data": {
    "status": "READY",
    "checks": { "database": "UP" }
  },
  "meta": { "requestId": "req_01HXYZ" }
}
If database is unavailable, return 503 SERVICE_UNAVAILABLE with a
generic error response. Do not disclose database credentials or
connection strings.





## Redis, BullMQ, And Background Processing

### Redis Responsibilities
Use Redis for:
- BullMQ queue storage and job coordination.
- Distributed rate-limit counters shared across API instances.
- Short-lived menu cache.
- Optional short-lived idempotency coordination where appropriate.

Do not use Redis as the source of truth for users, orders, payments,
inventory, or payment status. MySQL remains the source of truth.

Cache rules:
- Cache only public menu/category data.
- Suggested key: `menu:v1:<query-hash>`.
- Suggested TTL: 60-300 seconds.
- Invalidate relevant menu cache keys after staff creates or updates
  a category/product.
- Never cache private customer carts, payment secrets, or sensitive
  account data in a shared public cache.

### BullMQ Queues
Create these queues:
1. `payment-events`
   - Process verified Razorpay webhook events.
   - Reconcile payment state with stored payment/order records.
2. `order-events`
   - Run post-order tasks after an order transaction commits.
   - Example: record operational event and trigger future integrations.
3. `notifications`
   - Send order/payment email or other configured notifications.
4. `inventory-alerts`
   - Check low-stock thresholds and notify staff.

Workers:
- Run workers as a separate Node.js process/container from the Express API.
- Workers connect to the same Redis and MySQL services.
- Keep job processors idempotent; a job may run more than once.
- Use bounded retries with exponential backoff for transient failures.
- Move exhausted jobs to failed state and make them observable for
  manual inspection/retry.
- Set job timeouts and concurrency limits.
- Do not put passwords, access tokens, payment secrets, or full card
  details in job payloads.
- Prefer passing database IDs and loading current records inside jobs.
- Enqueue jobs only after the related database transaction commits.
- Use an outbox table or equivalent reliable enqueue pattern for
  critical payment/order events so a database commit cannot silently
  lose the job.

Example job payload:
{
  "paymentRecordId": "payrec_123",
  "providerEventId": "evt_razorpay_123"
}

### Docker Services
Docker Compose should include:
- `api`: Express HTTP API.
- `worker`: BullMQ worker process.
- `mysql`: persistent application database.
- `redis`: queue/cache/rate-limit backend.

Redis should not be publicly exposed. Use a private Docker network and
a password or other appropriate access control. Persist Redis data if
queue durability is required, and configure an appropriate Redis
persistence policy. MySQL data must use a persistent volume.

Example environment variables (store real values in `.env`, never Git):
```env
DATABASE_URL=mysql://...
REDIS_URL=redis://redis:6379
JWT_ACCESS_SECRET=...
JWT_REFRESH_SECRET=...
RAZORPAY_KEY_ID=...
RAZORPAY_KEY_SECRET=...
RAZORPAY_WEBHOOK_SECRET=...
APP_CURRENCY=INR
```

Do not use these example values as real credentials. In production,
use a secrets manager or protected deployment environment variables.



## Data Models
User
- id
- name
- email (unique)
- passwordHash
- role (CUSTOMER or STAFF)
- createdAt
- updatedAt
RefreshSession
- id
- userId
- tokenHash (unique)
- tokenFamilyId
- expiresAt
- revokedAt (nullable)
- createdAt
Category
- id
- name (unique)
- isActive
- createdAt
- updatedAt
Product
- id
- categoryId
- name
- description
- basePrice (DECIMAL)
- imageUrl (nullable)
- isAvailable
- isActive
- createdAt
- updatedAt
ProductOption
- id
- productId
- group (SIZE, MILK, EXTRA)
- name
- additionalPrice (DECIMAL)
- isAvailable
Cart
- id
- userId (unique)
- updatedAt
CartItem
- id
- cartId
- productId
- quantity
- selectedOptions (or normalized CartItemOption rows)
Order
- id
- orderNumber (unique)
- userId
- status
- subtotal (DECIMAL)
- tax (DECIMAL)
- total (DECIMAL)
- paymentMethod (CASH or RAZORPAY)
- paymentStatus (UNPAID, PENDING, PAID, FAILED, REFUNDED)
- idempotencyKey
- createdAt
- updatedAt
- cancelledAt (nullable)
- cancellationReason (nullable)

Payment
- id
- orderId
- provider (RAZORPAY or CASH)
- providerOrderId (nullable, unique)
- providerPaymentId (nullable, unique)
- amount (DECIMAL)
- currency
- status (CREATED, PENDING, AUTHORIZED, CAPTURED, FAILED, REFUNDED)
- failureCode (nullable)
- failureDescription (nullable)
- paidAt (nullable)
- createdAt
- updatedAt

PaymentWebhookEvent
- id
- providerEventId (unique)
- eventType
- paymentId (nullable)
- processingStatus
- receivedAt
- processedAt (nullable)

OutboxEvent
- id
- eventType
- aggregateId
- payload
- processedAt (nullable)
- createdAt
OrderItem
- id
- orderId
- productId (nullable if product later deactivated/deleted)
- productNameSnapshot
- optionsSnapshot
- unitPriceSnapshot (DECIMAL)
- quantity
- lineTotal (DECIMAL)
InventoryItem
- id
- name (unique)
- unit
- quantity
- lowStockThreshold
- updatedAt
StockAdjustment
- id
- inventoryItemId
- staffUserId
- type (ADD or REMOVE)
- quantity
- quantityBefore
- quantityAfter
- reason
- createdAt
OrderStatusHistory
- id
- orderId
- changedByUserId
- oldStatus
- newStatus
- createdAt
Use foreign keys, indexes, database constraints, and transactions.
Important constraints:
- User.email unique.
- Category.name unique.
- InventoryItem.name unique.
- Order.orderNumber unique.
- Idempotency key unique within the authenticated customer scope.
- RefreshSession.tokenHash unique.
- Cart.userId unique.





## Security And Business Rules
## Authentication
- Hash passwords using Argon2id or bcrypt.
- Use short-lived access tokens and rotating refresh tokens.
- Store only refresh-token hashes.
- Detect refresh-token reuse.
- Revoke refresh sessions on password change.
- Rate-limit register, login, and refresh.
## Authorization
- Enforce CUSTOMER and STAFF roles on every protected route.
- Customer receives 403 for staff endpoints.
- Staff accounts are provisioned through a trusted seed/setup process.
- Never trust role values sent by a client.
- Every customer-owned query must be scoped by authenticated user ID.
## Pricing And Cart
- Calculate all prices on the server.
- Revalidate products and options when cart is updated and at checkout.
- Reject unavailable products/options.
- Never accept client totals, tax, or prices.
- Cart replacement must be atomic.
## Orders
- Checkout must use a database transaction.
- Save immutable order-item and price snapshots.
- Require Idempotency-Key on order creation.
- Same key and same request returns the original order.
- Same key and different request returns 409.
- Enforce valid order status transitions.
- Customers can only view/cancel their own orders.
- Cancellation only while PLACED.
## Inventory
- All stock changes must be atomic.
- Stock must never become negative.
- Every manual adjustment must have a reason and actor.
- Do not implement recipe-based ingredient deduction in this version.
## Errors And Logging
- Use one centralized error handler.
- Return the standard error envelope.
- Include requestId in every response.
- Log useful diagnostic details on the server, but never log passwords,
  access tokens, refresh tokens, or secrets.
- Never return stack traces or raw database errors to clients.





## Implementation Order
## Phase 1 - Project Foundation
- TypeScript + Express structure.
- Environment configuration and validation.
- MySQL + Prisma connection.
- Standard success/error response utilities.
- Request ID middleware, validation, centralized error handler.
- Swagger/OpenAPI setup.
- Docker development setup.
## Phase 2 - Database And Auth
- Prisma models and migrations.
- Seed the first STAFF account securely.
- Customer registration and login.
- Refresh-token rotation and logout.
- Profile and password change.
- Authentication and role middleware.
## Phase 3 - Menu
- Categories.
- Public menu and product details.
- Staff product/category creation and updates.
- Product customization options.
## Phase 4 - Cart
- Get cart.
- Replace cart.
- Clear cart.
- Server-side pricing and option validation.
## Phase 5 - Orders
- Place order with transaction and idempotency.
- Customer order history and detail.
- Customer cancellation.
- Staff order queue and status transitions.
## Phase 6 - Inventory
- Inventory list and create.
- Stock adjustments.
- Low-stock calculation.
- Atomic stock checks.
## Phase 7 - Testing And Deployment
- Unit and integration tests.
- CUSTOMER/STAFF authorization tests.
- Ownership/IDOR tests.
- Cart pricing tampering tests.
- Duplicate order/idempotency tests.
- Concurrent inventory adjustment tests.
- Order state-transition tests.
- Swagger documentation for every endpoint.
- Production Docker build runs compiled JavaScript, not a dev watcher.
- Separate DEV and PROD environment configuration.
- Health/readiness checks and structured logs.
## 9. Required Test Cases
1. Public registration always creates CUSTOMER.
2. Sending role=STAFF during registration cannot create staff.
3. Duplicate email returns 409.
4. Invalid login does not reveal whether the email exists.
5. Expired or revoked refresh token is rejected.
6. Reusing a rotated refresh token revokes its token family.
7. CUSTOMER receives 403 from every STAFF endpoint.
8. Customer A cannot read or modify Customer B's cart.
9. Inactive product cannot be added to cart.
10. Option belonging to another product is rejected.
11. Client-supplied price/total/tax is rejected or ignored.
12. Invalid cart replacement leaves the previous cart unchanged.
13. Empty cart cannot be checked out.
14. Retrying order creation with the same idempotency key does not
    create a duplicate order.
15. Reusing an idempotency key with a different payload returns 409.
16. Customer cannot read another customer's order.
17. Customer cannot cancel an order after it is accepted.
18. Invalid staff order-status transition is rejected.
19. Concurrent stock removals cannot make inventory negative.
20. Every stock adjustment records actor, reason, and before/after stock.
21. Health can succeed while readiness fails if the database is down.
22. API errors never expose stack traces, secrets, or SQL details.
## 10. Definition Of Done
The first version is complete when:
- All 33 endpoints are implemented and documented.
- CUSTOMER and STAFF permissions are enforced.
- Customer data ownership is enforced on every relevant query.
- Cart and order totals are calculated only by the server.
- Order creation is transactional and idempotent.
- Order status transitions are validated.
- Inventory cannot become negative.
- Razorpay payment creation, signature verification, and webhook
  processing work end-to-end in test mode.
- BullMQ workers process jobs with safe retries and idempotency.
- Redis-backed rate limiting and menu cache invalidation work.
- Required tests pass.
- Prisma migrations and seed scripts work from a clean database.
- Swagger documents every endpoint, request body, response, and error.
- Production Docker runs compiled JavaScript.
- DEV and PROD use separate environment configuration.
