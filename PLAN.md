## Goal
Keep only the features required for a complete first version, with the
smallest number of endpoints that still teaches each backend concept once:
1. Customer and staff authentication.
2. Public menu browsing (Redis-cached).
3. Staff product management.
4. Customer cart.
5. Customer order placement and order history.
6. Razorpay online payment (webhook-driven) and cash payment.
7. Staff order processing.
8. Basic inventory management.
9. Background processing with BullMQ (payments, notifications, alerts, scheduled maintenance).
10. Health checks.

## Learning Map
- Password hashing, duplicate handling        -> POST /auth/register
- OTP generation, attempt limits, cooldown    -> POST /auth/otp
- JWT access tokens, enumeration-safe login   -> POST /auth/login
- Refresh-token rotation and reuse detection  -> POST /auth/refresh
- Session revocation                          -> POST /auth/logout
- Single-use expiring tokens, email via queue -> POST /auth/forgot-password
- Revoke all sessions on credential change    -> POST /auth/reset-password
- Auth middleware                             -> GET /users/me
- Pagination, search, cache-aside caching     -> GET /menu
- Multi-table transaction, cache invalidation -> POST /staff/menu/products
- Partial update, soft delete, price history  -> PATCH /staff/menu/products/:productId
- Atomic replace, server-side pricing         -> PUT /cart
- Idempotency, snapshots, outbox pattern      -> POST /orders
- Role-based query scoping, IDOR protection   -> GET /orders, GET /orders/:orderId
- State machine, optimistic locking           -> PATCH /orders/:orderId/status
- External API integration, safe retries      -> POST /orders/:orderId/payment
- HMAC webhooks, replay protection, queues    -> POST /webhooks/razorpay
- Conditional atomic update, audit trail      -> POST /staff/inventory/:itemId/adjustments
- Liveness vs readiness                       -> GET /

- Repeatable (cron) jobs                      -> maintenance queue
- Distributed rate limiting                   -> auth endpoints


## Roles
- Customer
- Staff
Customers and staff both register through POST /auth/register. 
Every registration needs an email OTP (POST /auth/otp, purpose REGISTER). 
Staff emails are listed in a StaffWhitelist table.

role STAFF requested + email whitelisted + OTP -> STAFF account.
role STAFF requested + email whitelisted + NO OTP -> refused (403).
role STAFF requested + email not whitelisted OTP/NO OTP -> refused (403).
role CUSTOMER requested + OTP -> CUSTOMER account.
role CUSTOMER requested + NO OTP -> refused (403).

## Api-Wide Conventions
Base URL:
  /api/v1
Content type:
  Content-Type: application/json
  Exception: POST /webhooks/razorpay reads the raw body
Authentication:
  Authorization: Bearer <accessToken>
All timestamps:
  ISO 8601 UTC, for example 2026-12-05T10:30:00.000Z
Money:
  Use decimal-safe database storage (DECIMAL(10,2)), not floating-point
  arithmetic. API examples show amounts as numbers in the shop's
  configured currency. Configure one currency for this version (INR).
  Razorpay works in paise (integer): convert with amount * 100 using a
  decimal library, never JavaScript float math.
Tax:
  TAX_RATE is an environment variable, default 0. Tax is computed on the
  server only. Why: keeps the field real without adding GST rules yet.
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
- Rate-limit registration, login, refresh, forgot-password, and
  reset-password endpoints (Redis-backed so limits are shared across API
  instances).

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
- 503 SERVICE_UNAVAILABLE: dependency (database/Redis) unavailable.
- 
Common error codes:
## - Validation_Error
## - Invalid_Credentials
## - Token_Expired
## - Token_Invalid
## - Forbidden
## - Resource_Not_Found
## - Email_Already_Exists
## - Invalid_Order_Status
## - Order_Version_Conflict
## - Payment_Not_Allowed
## - Insufficient_Stock
## - Idempotency_Key_Reused
## - Invalid_Webhook_Signature
## - Reset_Token_Invalid
## - Rate_Limit_Exceeded
## - Service_Unavailable
## - Internal_Error
Do not reveal whether an email exists during login. Use the same
INVALID_CREDENTIALS response for an unknown email and a wrong password.

## Api Endpoints

#### 1) POST /auth/register
Access: PUBLIC
Purpose: Create a customer account.
Why: teaches password hashing, input normalization, unique-constraint
handling, and "server assigns role".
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
- Reject duplicate email with 409 EMAIL_ALREADY_EXISTS (catch the DB
  unique-constraint error, do not rely only on a pre-check; two parallel
  requests can both pass a pre-check).
- Hash password using Argon2id or bcrypt.
- Never return password or passwordHash.
- Rate-limited (Redis).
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
Why: teaches JWT issuing, opaque refresh tokens stored as hashes, and
enumeration-safe errors.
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
- Apply rate limits by IP and by email (Redis counters).
- Invalid email and invalid password return the same 401 response.
  For unknown emails, still run a dummy hash compare so response time
  does not reveal whether the account exists.
- Never log passwords or tokens.
- Store only a hash of the refresh token in the database.
- Access token lifetime: 15 minutes (configurable).
- Refresh token lifetime: e.g. 7 days (configurable).
- Each login starts a new tokenFamilyId.
#### 3) POST /auth/refresh
Access: PUBLIC; requires a valid refresh token in body.
Why: teaches token rotation and stolen-token (reuse) detection.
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
- Rotate the refresh token on every successful refresh (revoke old row,
  create new row with the same tokenFamilyId) in one transaction.
- Store only its hash.
- Reuse of a previously rotated/revoked token revokes the related
  token family/session and requires login again.
- Reject expired, revoked, or unknown refresh tokens.
- Rate-limited (Redis).
#### 4) POST /auth/logout
Access: CUSTOMER, STAFF
Purpose: Revoke the current refresh session.
Why: teaches server-side session revocation (JWTs alone cannot be
revoked; the refresh session can).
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
Rules:
- The refresh token must belong to the authenticated user.
- Logout is idempotent: an already-revoked token still returns 200.
#### 4a) POST /auth/forgot-password
Access: PUBLIC
Purpose: Start a password reset by emailing a one-time reset link.
Why: teaches enumeration-safe responses, hashed single-use tokens with
expiry, and sending email through the notifications queue instead of
inside the request.
Request body:
{
  "email": "asha@example.com"
}
Success: 200 OK (always, whether or not the email exists)
{
  "success": true,
  "message": "If an account exists for this email, a reset link has been sent.",
  "data": null,
  "meta": { "requestId": "req_01HXYZ" }
}
Rules:
- Always return the same 200 response so the endpoint cannot be used to
  check which emails are registered.
- If the user exists, the API only writes an OutboxEvent
  (PASSWORD_RESET_REQUESTED) with payload { "userId": "usr_123" }.
  For an unknown email it does nothing, and the response is identical.
- The notifications worker then:
  1. Generates a random token (32+ bytes, crypto-secure).
  2. Stores only its SHA-256 hash in PasswordResetToken with expiresAt =
     now + 15 minutes (configurable), and marks earlier unused tokens
     for that user as used.
  3. Sends the email with <APP_URL>/reset-password?token=<raw-token>.
  Why the worker creates the token: the raw token never sits in a job
  payload, Redis, or logs; it exists only in the email.
  Why SHA-256 and not bcrypt: the token is long and random, so a fast
  hash is safe and lets you look it up by hash directly.
- Rate-limited by IP and by email (Redis), e.g. 3 requests per email per
  hour. Why: stops inbox flooding and token brute-force attempts.
#### 4b) POST /auth/reset-password
Access: PUBLIC; requires a valid reset token in body.
Purpose: Set a new password using the emailed token.
Why: teaches single-use token consumption and revoking every session
after a credential change. Also covers the "change password" need, so
PATCH /users/me/password stays out of v1.
Request body:
{
  "token": "<raw-reset-token>",
  "newPassword": "NewPassword@456"
}
Success: 200 OK
{
  "success": true,
  "message": "Password reset successfully. Please log in again.",
  "data": null,
  "meta": { "requestId": "req_01HXYZ" }
}
Rules:
- Hash the incoming token and look it up; reject unknown, expired, or
  already-used tokens with 400 RESET_TOKEN_INVALID (one generic error for
  all three cases).
- newPassword follows the same strength rules as registration.
- In one transaction: update passwordHash, set usedAt on the token
  (`WHERE id = ? AND usedAt IS NULL`, 0 rows -> RESET_TOKEN_INVALID so a
  token can be used only once even under parallel requests), and revoke
  all RefreshSession rows for the user.
- Optionally enqueue a "your password was changed" notification.
- Rate-limited (Redis).
#### 4c) POST /auth/otp
Access: PUBLIC
Purpose: Email a 6-digit one-time code for registration or password reset.
Why: one endpoint serves both flows (purpose field), and teaches OTP
generation, hashing, expiry, attempt limits, resend cooldown,
enumeration-safe responses, and sending email through the queue.
Request body:
{
  "email": "asha@example.com",
  "purpose": "REGISTER"
}
Allowed purpose: REGISTER, PASSWORD_RESET.
Success: 200 OK (always the same response)
{
  "success": true,
  "message": "If this email can receive a code, it has been sent.",
  "data": { "expiresIn": 600, "resendAfter": 60 },
  "meta": { "requestId": "req_01HXYZ" }
}
Rules:
- Always return the same 200 response so the endpoint cannot be used to
  check which emails are registered.
- REGISTER: send only if no account exists for the email.
  PASSWORD_RESET: send only if an account exists. In the other case do
  nothing and return the same response.
- Resend cooldown: Redis key `otp:cooldown:<purpose>:<email>` with a
  60-second TTL (SET NX). While it exists, do not send again (same
  response). Why: stops inbox flooding and SMTP cost.
- When sending, the API writes an OutboxEvent (OTP_REQUESTED) with
  payload { "email": "...", "purpose": "REGISTER" }. The notifications
  worker then:
  1. Generates a 6-digit code with crypto.randomInt (never Math.random).
  2. Marks earlier unused OTPs for the same (email, purpose) as used.
  3. Stores HMAC-SHA256(OTP_HMAC_SECRET, code) in EmailOtp with
     expiresAt = now + 10 minutes and attempts = 0.
  4. Emails the code.
  Why the worker creates the code: the raw code never sits in a job
  payload, Redis, or logs; it exists only in the email.
  Why HMAC with a secret and not plain SHA-256: a 6-digit code has only
  1,000,000 values, so a plain hash from a leaked database is reversed
  in milliseconds. Without the secret, it cannot be brute-forced offline.
- Rate-limited by IP and by email (Redis), e.g. 5 per email per hour.
OTP verification (used by register and reset-password):
- Load the latest unused, unexpired EmailOtp for (email, purpose).
  None -> OTP_INVALID.
- If attempts >= 5 -> OTP_INVALID (user must request a new code).
- Compare HMACs with a timing-safe compare. On mismatch, increment
  attempts and return OTP_INVALID.
  Why the attempt limit: 6 digits can be guessed; 5 tries out of
  1,000,000 makes guessing useless.
- On match, consume it inside the business transaction with
  `UPDATE ... SET usedAt = now() WHERE id = ? AND usedAt IS NULL`
  (0 rows -> OTP_INVALID), so a code works once even under parallel
  requests.
- One generic OTP_INVALID error for wrong, expired, used, or locked codes.
#### 5) GET /users/me
Access: CUSTOMER, STAFF
Purpose: Get the authenticated user's profile.
Why: the simplest protected route; used to build and test the auth
middleware. Frontend also uses it to restore the session on app load.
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
#### 6) GET /menu
Access: PUBLIC
Purpose: List active categories and available products with options.
Why: teaches filtering, search, pagination, and Redis cache-aside on the
busiest read endpoint. Also replaces a separate product-detail endpoint
because every product already includes its options here.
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
- Only options with isAvailable=true are returned.
- Do not expose internal inventory or staff-only fields.
- Caching (cache-aside):
  1. Read `menu:version` from Redis (default 1).
  2. Build key `menu:v<version>:<hash of normalized query>`.
  3. On hit, return cached data. On miss, query MySQL, store with TTL
     120 seconds, return.
  4. If Redis is down, serve from MySQL (cache is an optimisation, never
     a dependency for correctness).
- Categories are created through the seed script in this version.
#### 7) POST /staff/menu/products
Access: STAFF
Purpose: Create a product with its customization options.
Why: teaches a multi-table write in one transaction and cache
invalidation after a write.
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
- Option names must be unique within (product, group).
- Create product and options in one database transaction.
- After commit, INCR `menu:version` in Redis.
  Why version bump instead of deleting keys: deleting by pattern needs
  SCAN over the keyspace; bumping one counter makes every old key
  unreachable instantly and lets TTL clean them up.
#### 8) PATCH /staff/menu/products/:productId
Access: STAFF
Purpose: Update product details, price, availability, active state, or options.
Why: teaches partial updates, soft delete, and proving that price
changes do not alter historical orders (snapshots).
Request body example:
{
  "name": "Iced Latte",
  "basePrice": 160.00,
  "isAvailable": true,
  "isActive": true,
  "options": [
    { "id": "opt_1", "additionalPrice": 35.00, "isAvailable": true },
    { "group": "MILK", "name": "Almond milk", "additionalPrice": 30.00 }
  ]
}
Success: 200 OK
{
  "success": true,
  "message": "Product updated successfully",
  "data": {
    "id": "prd_1",
    "name": "Iced Latte",
    "basePrice": 160.00,
    "isAvailable": true,
    "isActive": true
  },
  "meta": { "requestId": "req_01HXYZ" }
}
Rules:
- All fields are optional, but at least one valid field is required.
- Option with id = update that option; option without id = create it.
  Options are never deleted; set isAvailable=false instead.
- Option updates must validate ownership by product (an option id from
  another product returns 422).
- Do not physically delete products. isActive=false hides the product.
- Price updates must not change historical order totals.
- Use one transaction; after commit, INCR `menu:version`.
#### 9) GET /cart
Access: CUSTOMER
Purpose: Get the authenticated customer's cart with current prices.
Why: carts are stored server-side so they survive device switches;
prices are recalculated on every read, never stored.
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
        "isAvailable": true,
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
Rules:
- If the customer has no cart, return an empty cart (do not 404).
- Items whose product/option became inactive or unavailable are returned
  with isAvailable=false and excluded from totals, so the UI can tell the
  customer instead of silently dropping them.
- Never cached in Redis (private data).
#### 10) PUT /cart
Access: CUSTOMER
Purpose: Replace the customer's entire cart in one atomic operation.
An empty items array clears the cart.
Why: teaches atomic replace and server-side pricing. One PUT covers add,
remove, change quantity, and clear, so no extra cart endpoints are needed.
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
Returns the same cart object as GET /cart.
Validation and rules:
- items is required and must be an array (max 50 lines).
- quantity must be an integer from 1 to 20.
- Product must exist, be active, and be available.
- Every option must exist, be available, and belong to that product.
- At most one option from SIZE and one from MILK per line; EXTRA may
  have several. Reject duplicate option ids.
- Server calculates all prices and totals.
- Client must not send unitPrice, subtotal, tax, discount, or total.
- Replace the cart in a transaction. Invalid input leaves the old cart unchanged.
- This endpoint replaces the whole cart; it does not append items.

Order statuses: PLACED, ACCEPTED, PREPARING, READY, COMPLETED, CANCELLED.
Order paymentStatus: UNPAID (cash), PENDING, PAID, FAILED.
#### 11) POST /orders
Access: CUSTOMER
Purpose: Place an order using the current cart.
Why: teaches idempotency keys, checkout transactions, immutable price
snapshots, and the outbox pattern for reliable background jobs.
Headers:
  Idempotency-Key: <unique-client-generated-key>
Request body:
{
  "paymentMethod": "RAZORPAY"
}
Allowed values: CASH, RAZORPAY.
For CASH, the server sets paymentStatus to UNPAID.
For RAZORPAY, the server sets paymentStatus to PENDING. The customer
then creates a Razorpay payment session using endpoint 15.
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
    "payment": null,
    "createdAt": "2026-12-05T10:30:00.000Z"
  },
  "meta": { "requestId": "req_01HXYZ" }
}
Rules:
- Cart must contain at least one available item.
- Revalidate product/option availability and prices at checkout.
- Calculate subtotal, tax, and total on the server.
- Use a database transaction to create order, order items, the first
  OrderStatusHistory row, and an OutboxEvent (ORDER_PLACED).
- Save immutable product name, option, unit price, quantity, and total
  snapshots so later menu changes do not alter old orders.
- Order number: from a per-year counter row updated inside the same
  transaction (SIP-<year>-<5-digit sequence>).
- Clear cart in the same transaction, only after order creation succeeds.
- Idempotency key is required. Store idempotencyKey and a hash of the
  request body (requestHash) on the order.
  Same user + same key + same body returns the original order (200).
  Same key with a different body returns 409 IDEMPOTENCY_KEY_REUSED.
  The hash covers the request body only, not the cart, because the cart
  is already cleared when a retry arrives.
  The unique constraint (userId, idempotencyKey) is the real guard
  against two parallel requests.
- No stock is deducted here. Inventory tracks ingredients and is not
  linked to products in this version (recipe deduction is deferred), so
  there is nothing to reserve.
- Never trust client-supplied order status, payment status, or totals.
#### 12) GET /orders
Access: CUSTOMER, STAFF
Purpose: List orders. Customers see only their own; staff see all.
Why: one endpoint teaches role-based query scoping instead of keeping
separate customer and staff list endpoints.
Query parameters:
- status (optional)
- fromDate (optional ISO date, STAFF only)
- toDate (optional ISO date, STAFF only)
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
      "customerName": "Asha Sharma",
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
Rules:
- CUSTOMER: the query always includes userId = authenticated user id,
  added in the service layer, never taken from the request.
- STAFF: no user filter; customerName is included.
- Sorted newest first.
#### 13) GET /orders/:orderId
Access: CUSTOMER, STAFF
Purpose: Get full order details, including payment status.
Why: teaches IDOR protection. Also replaces a separate payment-status
endpoint: the frontend polls this after Razorpay checkout.
Success: 200 OK
Uses the same order object returned by POST /orders, with "payment"
filled once a payment record exists:
  "payment": {
    "provider": "RAZORPAY",
    "status": "CAPTURED",
    "amount": 360.00,
    "currency": "INR",
    "paidAt": "2026-12-05T10:45:00.000Z"
  }
Staff also receive customerName and statusHistory.
Rules:
- CUSTOMER: query by both orderId and authenticated userId.
- Return 404 if the order does not exist or belongs to another customer
  (404, not 403, so ids cannot be probed).
- Do not expose password, token, or unrelated personal data.
#### 14) PATCH /orders/:orderId/status
Access: CUSTOMER, STAFF
Purpose: Move an order to its next valid state. Covers staff processing,
customer cancellation, and cash collection.
Why: teaches a role-aware state machine, optimistic locking, and audit
history. One endpoint replaces separate cancel and cash-payment endpoints.
Request body:
{
  "status": "ACCEPTED",
  "version": 3,
  "reason": "Placed by mistake"
}
- version: the order version the client last saw (required).
- reason: required only when status is CANCELLED.
Allowed transitions:
## Staff: Placed -> Accepted
## Staff: Accepted -> Preparing
## Staff: Preparing -> Ready
## Staff: Ready -> Completed
## Staff: Placed -> Cancelled
## Customer (own order only): Placed -> Cancelled
Success: 200 OK
{
  "success": true,
  "message": "Order status updated successfully",
  "data": {
    "id": "ord_1",
    "orderNumber": "SIP-2026-00001",
    "status": "ACCEPTED",
    "paymentStatus": "PAID",
    "version": 4,
    "updatedAt": "2026-12-05T10:40:00.000Z"
  },
  "meta": { "requestId": "req_01HXYZ" }
}
Rules:
- Reject every transition not listed above with 409 INVALID_ORDER_STATUS.
- Customer can only target their own order (404 otherwise) and only
  CANCELLED.
- Update with `WHERE id = ? AND version = ?` and increment version.
  0 rows updated -> 409 ORDER_VERSION_CONFLICT (another staff member
  changed it first).
- Insert an OrderStatusHistory row (actor, old, new, reason, timestamp)
  in the same transaction.
- Payment rules:
  - RAZORPAY orders: PLACED -> ACCEPTED requires paymentStatus PAID.
    Why: staff should not prepare an unpaid online order.
  - CASH orders: READY -> COMPLETED also records cash collection in the
    same transaction: create a Payment (provider CASH, status CAPTURED,
    amount = order total, recordedByUserId, paidAt) and set
    paymentStatus PAID. Why: in a cafe, cash is collected at handover;
    the state machine already guarantees this happens exactly once.
  - Cancellation is rejected when paymentStatus is PAID (refunds are
    deferred to a later version).
- After commit, write an OutboxEvent (ORDER_STATUS_CHANGED) so the
  customer is notified via the notifications queue.
- The client can never update totals or payment status here.
#### 15) POST /orders/:orderId/payment
Access: CUSTOMER (must own the order)
Purpose: Create (or reuse) the Razorpay order for an application order.
Why: teaches calling an external API safely: outside the DB transaction,
amount from the database only, and safe on retries.
Request body: none.
Success: 201 Created (200 when an existing session is reused)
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
- The order must use RAZORPAY, be PLACED, and not already be PAID;
  otherwise 409 PAYMENT_NOT_ALLOWED.
- One Payment row per order (Payment.orderId unique). A Razorpay order
  accepts multiple payment attempts, so a failed attempt is retried on
  the same Razorpay order; no new session is needed.
- Flow:
  1. Insert Payment (status CREATED) or load the existing one. The
     unique orderId stops two parallel requests from creating two.
  2. If providerOrderId is already set, return it (safe retry).
  3. Otherwise call Razorpay Orders API outside any DB transaction with
     amount in paise from the stored order total, currency INR, and
     receipt = orderNumber.
  4. Save providerOrderId, set status PENDING.
  If step 3 fails, the row stays CREATED and the next call retries it.
- Never accept an amount from the request.
- Return the public key ID only, never the Razorpay secret.
#### 16) POST /webhooks/razorpay
Access: PUBLIC endpoint; authenticated by Razorpay webhook signature
Purpose: Receive authoritative payment events from Razorpay.
Why: teaches HMAC verification on the raw body, replay protection, and
"acknowledge fast, process in a queue". This is the only source of truth
for online payment; a frontend verify endpoint is not needed.
Headers:
  X-Razorpay-Signature: <webhook-signature>
  X-Razorpay-Event-Id: <unique-event-id>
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
- Mount express.raw() for this route before express.json(); verify the
  HMAC-SHA256 signature against the exact raw body with a timing-safe
  compare. Invalid signature -> 400 INVALID_WEBHOOK_SIGNATURE.
- Insert PaymentWebhookEvent (providerEventId unique, raw payload) and an
  OutboxEvent in one transaction. A duplicate event id means a replay:
  return 200 and do nothing.
- Return 200 quickly; real processing happens in the payment-events queue.
- Handle payment.captured and payment.failed; acknowledge and ignore
  other event types.
- Never trust a browser redirect as proof of payment.
## E. Basic Inventory
Inventory is kept intentionally simple for the first version. It tracks
stock quantities for ingredients/items. Recipe-level automatic
ingredient consumption is not included yet. Inventory items are created
by the seed script in this version.
#### 17) GET /staff/inventory
Access: STAFF
Purpose: List inventory items.
Why: staff need to see stock; teaches computed fields (isLowStock) and
boolean query filters.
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
Rules:
- isLowStock = quantity <= lowStockThreshold.
- Not cached: stock must always be current.
#### 18) POST /staff/inventory/:itemId/adjustments
Access: STAFF
Purpose: Add or remove stock with an auditable adjustment record.
Why: teaches concurrency-safe conditional updates, audit trails, and
triggering a background job from a business event.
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
- quantity must be a positive number; reason is required (3-200 chars).
- REMOVE uses `UPDATE ... SET quantity = quantity - ? WHERE id = ? AND
  quantity >= ?`. 0 rows updated -> 409 INSUFFICIENT_STOCK.
  Why: a read-then-write check lets two parallel removals both pass.
- Record staff actor, reason, before/after quantity, and timestamp in the
  same transaction.
- If a REMOVE crosses below lowStockThreshold, enqueue an
  inventory-alerts job after commit (jobId = itemId + adjustmentId).
- Never expose a generic endpoint that overwrites quantity without
  an adjustment record. 
#### 19) GET /
Access: PUBLIC
Purpose: Liveness check. Confirms the Node process is running.
Why: lets Docker/orchestrators restart a dead process. Must not touch
the database, so a DB outage does not trigger restart loops.
Success: 200 OK
{
  "success": true,
  "message": "Service is alive",
  "data": { "status": "UP" },
  "meta": { "requestId": "req_01HXYZ" }
}
If the database or Redis is unavailable, return 503 SERVICE_UNAVAILABLE
with a generic error response. Do not disclose credentials or
connection strings.




## Removed From V1 (and why)
- GET /menu/products/:productId: GET /menu already returns each product
  with its options.
- POST /staff/categories: categories rarely change; seeded. Product
  create already teaches validation and unique constraints.
- PATCH /users/me: editing a name teaches nothing new beyond PATCH 8.
- PATCH /users/me/password: a logged-in user can use the OTP reset
  flow; reset-password already teaches verify + rehash + revoke all
  sessions.
- POST /auth/forgot-password: replaced by POST /auth/otp with purpose
  PASSWORD_RESET (one endpoint for every emailed code).
- DELETE /cart: PUT /cart with an empty items array clears the cart.
- POST /orders/:orderId/cancel: merged into PATCH /orders/:orderId/status
  as a customer-only transition.
- GET /staff/orders and GET /staff/orders/:orderId: merged into GET
  /orders and GET /orders/:orderId with role-based scoping.
- POST /payments/razorpay/verify: the webhook is the source of truth and
  already teaches HMAC; the frontend polls GET /orders/:orderId instead.
- GET /orders/:orderId/payment: payment is embedded in GET /orders/:orderId.
- POST /staff/orders/:orderId/cash-payment: cash is recorded on the
  READY -> COMPLETED transition.
- POST /staff/inventory: inventory items are seeded; adjustments teach
  the important concurrency lesson.
Add these back in a later version when the product needs them.
 
 
 
 
 
## Redis, BullMQ, And Background Processing
 
### Redis Responsibilities
Use Redis for:
- BullMQ queue storage and job coordination.
- Distributed rate-limit counters shared across API instances.
- Short-lived public menu cache.
 
Do not use Redis as the source of truth for users, orders, payments,
inventory, or payment status. MySQL remains the source of truth.
Idempotency uses the MySQL unique constraint only. Why: a Redis lock
would duplicate a guarantee the database already gives.
 
Redis configuration:
- maxmemory-policy noeviction. Why: BullMQ requires it; evicting queue
  keys silently loses jobs. Cache keys always have a TTL, so they still
  expire.
- appendonly yes (AOF) so queued jobs survive a Redis restart.
 
Cache rules:
- Cache only public menu/category data.
- Key: `menu:v<menu:version>:<query-hash>`.
- TTL: 120 seconds (configurable 60-300).
- Invalidate by INCR `menu:version` after staff creates or updates a
  product (endpoints 7 and 8) and after the seed script runs.
- Never cache private customer carts, orders, payment data, or inventory.
 
### BullMQ Queues
Create these queues:
1. `payment-events`
   - Process verified Razorpay webhook events.
   - Job: { "webhookEventId": "whe_123" }. Worker loads the event, finds
     the Payment by providerOrderId, and in one transaction:
     - payment.captured: check amount and currency equal the stored
       Payment; set Payment CAPTURED, providerPaymentId, paidAt; set
       order paymentStatus PAID; add OutboxEvent PAYMENT_CAPTURED.
       Amount mismatch -> do not mark paid; mark event FAILED and log.
     - payment.failed: set Payment FAILED and order paymentStatus FAILED,
       unless already CAPTURED (captured always wins).
     - If the order was already CANCELLED, record the capture and flag
       it for manual refund (log + staff notification).
   - Mark PaymentWebhookEvent processed. Re-running is a no-op.
   Why: teaches idempotent processors and keeping slow work off the
   request path.
2. `notifications`
   - OTP emails (registration and password reset), order placed, status
     changed, payment captured, low-stock alerts.
   - Use a Notifier interface; in DEV it sends to Mailpit (so you can
     read real OTP emails) or logs. In PROD use an SMTP/email provider.
     Why: the lesson is queues and retries, not email deliverability.
   - OTP jobs: attempts 3, timeout 10 seconds. If the job runs again after
     a retry, it creates a fresh code (the old one is marked used), so a
     user never holds two valid codes.
   - jobId = outboxEventId so a duplicate enqueue sends once.
   (Replaces the old `order-events` queue, whose only job was triggering
   notifications.)
3. `inventory-alerts`
   - Re-check the item's current stock (it may have been refilled) and,
     if still low, enqueue a notifications job for staff.
4. `maintenance` (repeatable / cron jobs)
   - outbox-relay, every 5 seconds: read unprocessed OutboxEvent rows,
     add the matching job with jobId = outboxEvent.id, set processedAt.
   - expire-unpaid-orders, every 5 minutes: cancel RAZORPAY orders still
     PLACED + PENDING after 30 minutes (system actor in status history).
   - cleanup-refresh-sessions, daily: delete expired/revoked sessions
     older than 30 days, and EmailOtp rows older than 1 day.
   Why: teaches scheduled jobs and the outbox relay in one place.
 
Reliable enqueue (outbox pattern):
- Critical events (OTP_REQUESTED, ORDER_PLACED, ORDER_STATUS_CHANGED,
  WEBHOOK_RECEIVED, PAYMENT_CAPTURED) are written as OutboxEvent rows inside the business
  transaction.
- Fast path: after commit the API tries to enqueue immediately with
  jobId = outboxEvent.id and sets processedAt. If Redis is down, the
  relay picks it up later. Same jobId means no duplicate jobs.
 
Workers:
- Run workers as a separate Node.js process/container from the Express API.
- Workers connect to the same Redis and MySQL services.
- Keep job processors idempotent; a job may run more than once.
- Retries: attempts 5, exponential backoff starting at 2 seconds.
- Exhausted jobs stay in the failed set; inspect them with Bull Board in
  DEV only (not exposed in PROD, not counted as an API endpoint).
- Concurrency: payment-events 5, notifications 10, others 2.
- Set job timeouts.
- Graceful shutdown: on SIGTERM, worker.close() so in-flight jobs finish.
- Do not put passwords, access tokens, payment secrets, or full card
  details in job payloads.
- Pass database IDs and load current records inside jobs.
 
Example job payload:
{
  "webhookEventId": "whe_123"
}
 
### Docker Services
Docker Compose should include:
- `api`: Express HTTP API.
- `worker`: BullMQ worker process (same image, different start command).
- `mysql`: persistent application database.
- `redis`: queue/cache/rate-limit backend.
- `mailpit` (DEV only): local inbox to read OTP and notification emails.
 
Redis should not be publicly exposed. Use a private Docker network and
a password. Persist Redis data with AOF (queue durability).
MySQL data must use a persistent volume.
For local webhook testing, expose the API with a tunnel (e.g. ngrok) and
use Razorpay test mode.
 
Example environment variables (store real values in `.env`, never Git):
```env
DATABASE_URL=mysql://...
REDIS_URL=redis://:password@redis:6379
JWT_ACCESS_SECRET=...
JWT_REFRESH_SECRET=...
RAZORPAY_KEY_ID=...
RAZORPAY_KEY_SECRET=...
RAZORPAY_WEBHOOK_SECRET=...
APP_CURRENCY=INR
TAX_RATE=0
MENU_CACHE_TTL_SECONDS=120
UNPAID_ORDER_EXPIRY_MINUTES=30
APP_URL=http://localhost:5173
OTP_TTL_MINUTES=10
OTP_MAX_ATTEMPTS=5
OTP_RESEND_COOLDOWN_SECONDS=60
OTP_HMAC_SECRET=...
SMTP_HOST=mailpit
SMTP_PORT=1025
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
StaffWhitelist
- id
- email (unique, normalized lowercase)
- addedBy (text, who ran the script)
- usedAt (nullable, set when the staff account is created)
- createdAt
EmailOtp
- id
- email (normalized lowercase)
- purpose (REGISTER or PASSWORD_RESET)
- codeHash (HMAC-SHA256)
- attempts (integer, default 0)
- expiresAt
- usedAt (nullable)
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
CartItemOption
- id
- cartItemId
- optionId
Order
- id
- orderNumber (unique)
- userId
- status
- version (integer, for optimistic locking)
- subtotal (DECIMAL)
- tax (DECIMAL)
- total (DECIMAL)
- paymentMethod (CASH or RAZORPAY)
- paymentStatus (UNPAID, PENDING, PAID, FAILED)
- idempotencyKey
- requestHash
- createdAt
- updatedAt
- cancelledAt (nullable)
- cancellationReason (nullable)
OrderCounter
- year (unique)
- lastValue
 
Payment
- id
- orderId (unique)
- provider (RAZORPAY or CASH)
- providerOrderId (nullable, unique)
- providerPaymentId (nullable, unique)
- amount (DECIMAL)
- currency
- status (CREATED, PENDING, CAPTURED, FAILED)
- failureCode (nullable)
- failureDescription (nullable)
- recordedByUserId (nullable, set for CASH)
- paidAt (nullable)
- createdAt
- updatedAt
 
PaymentWebhookEvent
- id
- providerEventId (unique)
- eventType
- payload (JSON)
- paymentId (nullable)
- processingStatus (RECEIVED, PROCESSED, FAILED)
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
- productId (nullable)
- productNameSnapshot
- optionsSnapshot (JSON)
- unitPriceSnapshot (DECIMAL)
- quantity
- lineTotal (DECIMAL)
InventoryItem
- id
- name (unique)
- unit (ML, L, G, KG, PCS)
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
- changedByUserId (nullable for system jobs)
- oldStatus (nullable for the first row)
- newStatus
- reason (nullable)
- createdAt
Use foreign keys, indexes, database constraints, and transactions.
Important constraints:
- User.email unique.
- Category.name unique.
- InventoryItem.name unique.
- Order.orderNumber unique.
- (Order.userId, Order.idempotencyKey) unique.
- RefreshSession.tokenHash unique.
- StaffWhitelist.email unique.
- Index EmailOtp(email, purpose, createdAt) for the latest-code lookup.
- Cart.userId unique.
- Payment.orderId unique.
- PaymentWebhookEvent.providerEventId unique.
- Index OutboxEvent(processedAt, createdAt) for the relay.
- Index Order(status, createdAt) for staff lists.
 
 
 
 
 
## Security And Business Rules
## Authentication
- Hash passwords using Argon2id or bcrypt.
- Use short-lived access tokens and rotating refresh tokens.
- Store only refresh-token hashes.
- Detect refresh-token reuse and revoke the whole token family.
- Every registration and password reset requires an email OTP.
- OTPs are 6 digits from a crypto-secure source, stored as HMAC hashes,
  single-use, valid 10 minutes, locked after 5 wrong attempts, and
  resendable after 60 seconds.
- A successful password reset revokes all refresh sessions.
- POST /auth/otp never reveals whether an email is registered.
- Rate-limit register, login, refresh, otp, and reset-password with
  Redis-backed counters.
## Authorization
- Enforce CUSTOMER and STAFF roles on every protected route.
- Customer receives 403 for /staff/* endpoints.
- Shared endpoints (GET /orders, GET /orders/:orderId,
  PATCH /orders/:orderId/status) scope by role in the service layer.
- STAFF role is granted only when the user requests it, the email is in
  StaffWhitelist, and the email was verified by OTP in the same request.
- The whitelist is changed only by the staff:whitelist CLI script, never
  by an API endpoint.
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
- Enforce valid, role-aware order status transitions with optimistic locking.
- Customers can only view/cancel their own orders.
- Cancellation only while PLACED and not PAID.
## Payments
- Online payment is marked PAID only by a verified webhook processed in
  the payment-events queue.
- Amount and currency in the webhook must match the stored Payment.
- Cash is recorded only on the READY -> COMPLETED transition by staff.
## Inventory
- All stock changes must be atomic.
- Stock must never become negative.
- Every manual adjustment must have a reason and actor.
- Do not implement recipe-based ingredient deduction in this version.
## Errors And Logging
- Use one centralized error handler.
- Return the standard error envelope.
- Include requestId in every response and in worker logs (pass it in
  job data for traceability).
- Log useful diagnostic details on the server, but never log passwords,
  access tokens, refresh tokens, or secrets.
- Never return stack traces or raw database errors to clients.
 
 
## Implementation Order
## Phase 1 - Project Foundation
- TypeScript + Express structure.
- Environment configuration and validation.
- MySQL + Prisma connection; Redis connection.
- Standard success/error response utilities.
- Request ID middleware, validation, centralized error handler.
- Swagger setup.
- Docker development setup (api, mysql, redis).
- Health and readiness endpoints (19, 20).
## Phase 2 - Database And Auth
- Prisma models and migrations.
- Seed script: categories and inventory items.
- staff:whitelist CLI script: adds an email to StaffWhitelist.
- Minimal worker: outbox relay and notifications queue with Mailpit, plus
  POST /auth/otp (4a). Why here and not Phase 6: registration needs the
  OTP email, so the email path must exist before register can work.
- Register with OTP and whitelist role, login, refresh rotation, logout,
  reset-password, GET /users/me (1-5, 4b).
- Authentication and role middleware.
- Redis-backed rate limiting.
## Phase 3 - Menu And Caching
- Public menu with pagination and search (6).
- Staff product create/update with options (7, 8).
- Redis cache-aside and version-based invalidation.
## Phase 4 - Cart
- GET and PUT cart (9, 10).
- Server-side pricing and option validation.
## Phase 5 - Orders
- Place order with transaction, idempotency, snapshots, outbox (11).
- Role-scoped order list and detail (12, 13).
- Role-aware status transitions with optimistic locking and cash
  recording (14).
## Phase 6 - Background Processing
- Remaining maintenance jobs: expire-unpaid-orders,
  cleanup-refresh-sessions (the outbox relay already exists from Phase 2).
- Order and payment notifications on the existing notifications queue.
Why before payments: the payment flow depends on the outbox relay and
worker being in place.
## Phase 7 - Payments
- Razorpay payment session (15).
- Webhook endpoint with raw-body signature verification (16).
- payment-events processor.
- End-to-end test in Razorpay test mode via a tunnel.
## Phase 8 - Inventory
- Inventory list (17) and stock adjustments (18).
- Low-stock calculation and inventory-alerts queue.
## Phase 9 - Testing And Deployment
- Unit and integration tests.
- CUSTOMER/STAFF authorization tests.
- Ownership/IDOR tests.
- Cart pricing tampering tests.
- Duplicate order/idempotency tests.
- Concurrent inventory adjustment tests.
- Order state-transition tests.
- Webhook and job idempotency tests.
- Swagger documentation for every endpoint.
- Production Docker build runs compiled JavaScript, not a dev watcher.
- Separate DEV and PROD environment configuration.
- Health/readiness checks and structured logs.
## 9. Required Test Cases
1. Registration without a role always creates CUSTOMER.
2. Requesting role STAFF with a non-whitelisted email returns 403.
2a. Requesting role STAFF with a whitelisted email creates STAFF.
2b. Registration with a wrong, expired, or used OTP is rejected.
2c. After 5 wrong OTP attempts, even the correct code is rejected.
2d. An OTP issued for one email cannot be used for another email or
    for a different purpose.
3. Duplicate email returns 409.
4. Invalid login does not reveal whether the email exists.
5. Expired or revoked refresh token is rejected.
6. Reusing a rotated refresh token revokes its token family.
7. CUSTOMER receives 403 from every /staff/* endpoint.
8. Customer A cannot read or modify Customer B's cart.
9. Inactive product cannot be added to cart.
10. Option belonging to another product is rejected.
11. Client-supplied price/total/tax is rejected or ignored.
12. Invalid cart replacement leaves the previous cart unchanged.
13. Empty cart cannot be checked out.
14. Retrying order creation with the same idempotency key does not
    create a duplicate order.
15. Reusing an idempotency key with a different payload returns 409.
16. Customer cannot read another customer's order (404).
17. Customer cannot cancel an order after it is accepted.
18. Customer cannot move an order to any status other than CANCELLED.
19. Invalid staff order-status transition is rejected.
20. Two concurrent staff updates with the same version: one succeeds,
    one gets 409 ORDER_VERSION_CONFLICT.
21. RAZORPAY order cannot be accepted before it is PAID.
22. Completing a CASH order records exactly one cash payment.
23. Webhook with an invalid signature is rejected.
24. Replaying the same webhook event id processes it only once.
25. Webhook with a mismatched amount does not mark the order paid.
26. Running a payment-events job twice has no extra effect.
27. An outbox event committed while Redis is down is enqueued after
    Redis recovers.
28. Menu cache is served on the second request and refreshed after a
    product update.
29. Menu still works (from MySQL) when Redis is down.
30. Concurrent stock removals cannot make inventory negative.
31. Every stock adjustment records actor, reason, and before/after stock.
32. Health can succeed while readiness fails if the database is down.
33. API errors never expose stack traces, secrets, or SQL details.
34. POST /auth/otp returns the same response for known and unknown emails.
35. A second OTP request within 60 seconds does not send another email.
36. An OTP works once; a second use is rejected.
37. A successful reset revokes all existing refresh sessions.
## 10. Definition Of Done
The first version is complete when:
- All 22 endpoints are implemented and documented.
- Password reset works end-to-end (OTP received in Mailpit, password
  changes, old sessions are logged out).
- CUSTOMER and STAFF permissions are enforced.
- Customer data ownership is enforced on every relevant query.
- Cart and order totals are calculated only by the server.
- Order creation is transactional and idempotent.
- Order status transitions are validated with optimistic locking.
- Inventory cannot become negative.
- Razorpay payment creation and webhook processing work end-to-end in
  test mode.
- BullMQ workers process jobs with safe retries and idempotency, and the
  outbox relay recovers jobs after a Redis outage.
- Redis-backed rate limiting and menu cache invalidation work.
- Required tests pass.
- Prisma migrations and seed scripts work from a clean database.
- Staff onboarding works end-to-end: staff:whitelist -> request OTP ->
  OTP in Mailpit -> register with role STAFF -> account has role STAFF.
- Swagger documents every endpoint, request body, response, and error.
- Production Docker runs compiled JavaScript.
- DEV and PROD use separate environment configuration.