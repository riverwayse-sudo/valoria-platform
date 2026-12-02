# Platform scenario matrix

| ID | Scenario | Expected invariant | Current status |
|---|---|---|---|
| AUTH-01 | Fresh signup and confirmation | One account; secure session; Taster is next | Partial: route/confirmation smoke exists |
| AUTH-02 | Existing unconfirmed account recovery | Safe resend/confirm; no duplicate identity | Gap: end-to-end proof required |
| JOURNEY-01 | Existing account with incomplete Taster | Resume correct Taster step | Gap: scenario coverage required |
| JOURNEY-02 | Taster complete, full assessment incomplete | Sign in and enter full assessment | Gap: scenario coverage required |
| STATE-01 | Full assessment reload/resume | Exact saved full progress restored | Partial: persistence exists; end-to-end proof required |
| STATE-02 | Taster/full state isolation | No shared or subtracted answers | Partial: code contract exists; test assertion required |
| RETRY-01 | Repeated Taster completion | One canonical completion | Partial: staging retry audit exists |
| RETRY-02 | Repeated full submission | One canonical submission/result | Gap: scenario coverage required |
| TOKEN-01 | Expired/replayed/mismatched handoff | Fail closed; no cross-link | Gap: negative tests required |
| SCORE-01 | Approved scoring golden fixture | Exact PRIME points and merit tier | Blocked: approved fixture values required |
| MARKET-01 | Eligibility boundary | Eligibility and public listing remain distinct | Gap: boundary tests required |
| MARKET-02 | Multiple capabilities | One canonical account/profile | Gap: identity projection tests required |
| AUTHZ-01 | Cross-account read/write | Denied; no private data disclosure | Partial: ownership checks exist; cross-account matrix required |

Status is an honest coverage assessment from repository inspection, not a claim that these scenarios have passed. Update only after executable tests and recorded results exist.
