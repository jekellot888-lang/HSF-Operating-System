# Roles and permissions

A person can hold several roles, each either for one company or (Chairman and Administrator only) for the whole group.
A permission held for one company gives nothing in another. The matrix lives in `migrations/0002_reference_data.sql`.

| Permission | Chairman | Admin | Finance | Bus. Dev | Procurement | Operations | Staff |
| --- | :-: | :-: | :-: | :-: | :-: | :-: | :-: |
| See opportunities | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Create / edit opportunities |  |  |  | ✓ | ✓ |  |  |
| Move between stages | ✓ |  |  | ✓ | ✓ |  |  |
| Verify / reject a document |  |  |  |  | ✓ |  |  |
| See tasks and matters | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Create and assign tasks | ✓ |  | ✓ | ✓ | ✓ | ✓ |  |
| Update tasks | ✓ |  | ✓ | ✓ | ✓ | ✓ | own only |
| Ask for a decision | ✓ |  | ✓ | ✓ | ✓ | ✓ | ✓ |
| Decide approvals | ✓ |  |  |  |  |  |  |
| Submit weekly update |  |  | ✓ | ✓ | ✓ | ✓ | ✓ |
| See contracts | ✓ |  | ✓ | ✓ | ✓ | ✓ |  |
| Create / edit contracts |  |  | ✓ |  |  | ✓ |  |
| See financial figures | ✓ |  | ✓ |  |  |  |  |
| Record payments, obligations |  |  | ✓ |  |  |  |  |
| Confirm a payment received |  |  | ✓ |  |  |  |  |
| Read the audit log | ✓ | ✓ (no financial entries) |  |  |  |  |  |
| Manage accounts and roles |  | ✓ |  |  |  |  |  |

Rules the server enforces beyond the matrix:

- Nobody can decide their own approval request.
- Rejecting or returning a request needs a reason; recording a loss needs a reason; changing a paid status needs a reason.
- Only Finance may enter a contract's signed value.
- Work can only be assigned to someone who belongs to that company.
- An administrator cannot deactivate their own account.
