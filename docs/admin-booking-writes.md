# Admin booking writes (status, payment, assignment)

Ops changes persist in MongoDB via `PATCH /api/bookings/[id]`.

## Fields

- `status`
- `paymentStatus`
- `assignedDriverId` — set a driver id, or `null` to **unassign**

## Assign → status rule

| Current status | On assign | On unassign |
|----------------|-----------|-------------|
| `BOOKED` | set `SCHEDULED` | unchanged |
| `SCHEDULED` or later (`COLLECTED`…`DELIVERED`) | **status unchanged** | unchanged |

Never silently reset a `CLEANING` (etc.) job back to `SCHEDULED`.

## Collection and delivery confirmations

The driver completes a stop via `POST /api/bookings/[id]/confirmation`.

- Collection requires a client signature. The server records the assigned
  driver's name and timestamp with the private signature.
- Delivery requires the client's checked clean-and-satisfactory confirmation,
  name, signature, and server timestamp. Comments are optional.
- If the client is absent, the driver returns without completing the stop.
- `PATCH /api/bookings/[id]` rejects transitions to `COLLECTED` or `DELIVERED`
  unless the corresponding confirmation has already been recorded.
- In production, signature objects are private S3 files. In development only,
  signatures can be stored under the git-ignored `.local-private/` directory
  when S3 is not configured. Local signature links require full-admin
  authentication and expire after 15 minutes. Customer and technician booking
  payloads omit signature data.

## Collection tag rule

The technician confirmation endpoint rejects collection with HTTP 409 when
`rug.tagCode` is missing or blank. The booking status remains unchanged until
tag intake succeeds. Full admins can still use the status control when the
client signature is already recorded.

## Auth

- Technician: may only complete their active stop with the client confirmation
- Admin: ops writes require `adminTier === "full"` (marketing-only → 403)
- Client / anonymous: 401/403

## UI

Admin detail (`/admin/bookings/[id]`) uses optimistic updates; on PATCH failure the store rolls back and shows an error toast.
