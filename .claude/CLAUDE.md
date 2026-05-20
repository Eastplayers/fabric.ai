\## DLoom Development Framework (Added 2026-05-11)



\### MANDATORY: Read before every session

1\. Read SPEC.md — understand FR-IDs and system architecture

2\. Read BUG\_LOG.md — know current known issues before touching code

3\. Check git log — understand recent changes



\### Development Rules

\- Every prompt = ONE feature or ONE bug fix only

\- Always reference FR-ID from SPEC.md

\- Never modify files outside stated scope

\- Run npm run dev and verify before reporting done

\- After each feature: remind Marco to run git commit



\### Bug Fix Protocol

\- Do NOT fix bugs not listed in BUG\_LOG.md

\- State which FR-ID is affected

\- State root cause before writing any code

\- State which files will be changed before changing them

\- Never fix multiple bugs in one session



\### Commit Message Format

feat(FR-XXX): short description

fix(FR-XXX): short description

refactor(FR-XXX): short description

docs(FR-XXX): short description



\### QC Before Commit

\- Run npm run build — must be zero errors

\- Test the specific FR-ID acceptance criteria

\- Verify no regression on previously working features



\### Key Files

\- SPEC.md — full system specification with FR-IDs

\- BUG\_LOG.md — known bugs pending fix

\- TEST\_CASES.md — QC checklist per feature

\- .env — at C:\\Ha\\dloom\\.env (DATABASE\_URL + JWT\_SECRET)

