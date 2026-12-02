---
description: Project-specific glossary and naming learnings that should apply across the repository.
---

# Learnings

- In CCF Eastwood terminology, **DGroup** or **DGroups** is the internal nickname for **Small Group** or **Small Groups**. Treat the terms as equivalent when interpreting prompts, proposing copy, naming routes, or discussing features.
- When a user refers to DGroups, map that to the existing `SmallGroup` domain model, routes, and workflows unless they explicitly describe a different concept.
- For short public-facing URLs related to updating small-group information, prefer names that can use the DGroup term naturally, such as `/update-dgroup`, while keeping internal code and schema names aligned with `SmallGroup`.
- Couples DGroups share leadership with the saved leader's member-linked spouse from Family records, even when neither spouse is on that group's roster; Regular DGroups keep individual leadership. Use `withDGroupCoLeaders`, `getMemberLedDGroups`, and the client-safe `dGroupLeaders` helpers rather than treating the physical `SmallGroup.leaderId` or Prisma `ledGroups` relation as the complete Couples leadership list. The Couples detail page's explicit husband/wife action writes Family roles atomically, requires both Members and SmallGroups write permission, and never changes roster membership or replaces an existing spouse.
