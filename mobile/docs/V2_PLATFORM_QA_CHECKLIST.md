# Version 2.0 Platform QA Checklist

## Entitlements And Billing
- Verify every tier resolves through deterministic entitlement records: free, plus, pro, family, trainer, enterprise.
- Confirm expired, cancelled, or past-due entitlements fall back to free capabilities.
- Do not ship real payment UI until a billing provider is connected and tested.
- Audit entitlement changes with actor, entity, and payload context.

## Roles And Permissions
- Confirm individual users can access only their own profile, plans, sessions, metrics, wellness summaries, audit logs, and export requests.
- Confirm organization dashboards require an active enterprise entitlement plus owner/admin membership.
- Confirm trainer-client actions require an active trainer/enterprise entitlement and an active relationship permission.
- Test family and organization membership upserts under RLS before production use.

## Program Marketplace Foundation
- Validate custom and trainer-assigned programs before turning them into live workout days.
- Unsupported exercises must run timer-only and must not invent reps or form quality.
- Public or marketplace program browsing needs separate read policies before launch; current schema is owner-scoped.

## AI And Realtime Guardrails
- AI can explain, summarize, translate, and personalize tone.
- AI must never invent reps, sets, timers, form faults, calories, safety state, or completion.
- AI plan edits must pass deterministic validation before persistence.
- AI must not diagnose, treat, or claim medical certainty.

## Recovery, Nutrition, Sleep, Wearables
- Treat nutrition, sleep, recovery, and wearable data as inputs to conservative readiness rules only.
- Do not make medical claims or diagnose fatigue, injury, sleep disorders, or heart conditions.
- Apple Health and Google Fit provider interfaces are modeled, but native sync must be verified on real devices before launch.

## Data Export And Privacy
- Verify JSON and CSV export request creation.
- Confirm export scope is explicit and user-owned.
- Confirm audit logs exist for data export requests, plan revisions, safety stops, and entitlement changes.
- Do not use user-editable metadata for authorization decisions.

## Native Verification Not Covered By Windows
- Apple Health native sync.
- Google Fit native sync.
- iOS camera/pose thermal behavior beyond the existing native pose QA.
- App Store billing or server billing webhooks.
