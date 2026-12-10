# Notes: what building this template taught me

Each entry: what happened, the layer it belongs to, and the fix.
Status is OPEN until the fix is merged.

## Findings from the first real project (template-test)

1. Two unconfigured clones collide. (Boundary) FIXED
   Before init, every project has the same compose and container names,
   so VS Code attached the new project to the template's container.
   Fix: let Docker derive names from the folder instead of fixed names.

2. Init orphans the containers created before it ran. (Boundary) OPEN
   The rename left the old containers holding port 3000, and the
   rebuild failed with "port is already allocated".
   Fix: same as 1, or init prints the cleanup command in "Next steps".

3. A rebuild is required after init. (Harness) OPEN
   The running container keeps the old names until it is rebuilt.
   Fix: init says so in "Next steps", and the README lists the step.

4. Init cannot apply branch protection from inside the container.
   (Boundary) OPEN
   gh is not in the container by design. Init reported "NOT applied"
   honestly, which is correct.
   Fix: README says to run the printed command from the host.

5. Init's template guard does not work inside the container. (Harness)
   FIXED (AC-1.7)
   It refuses on a template repo only when gh is signed in, which never
   happens in the container. I nearly ran init in a clone of the
   template itself.
   Fix: also refuse when the git remote still points at the template.

6. The firewall hides its real error. (Boundary) OPEN
   The log said only "failed to apply; refusing to start", five times.
   Failing closed is right. Failing silently is not.
   Fix: print the failing command and its error before exiting.

7. Firewall startup depends on Colima's networking. (Boundary) OPEN
   The firewall failed until `colima restart`.
   Fix: README troubleshooting entry. Check whether the script fetches
   anything rate-limited at every start, and cache it if so.

8. A fresh container has no git identity. (Harness) OPEN
   The agent's first commit failed. It stopped and reported instead of
   inventing an author, which is the behaviour I want.
   Fix: init asks for name and email, or the README lists the two
   `git config` lines.

9. Pasted multi-line commands were swallowed by init's question.
   (Harness) OPEN
   Init read the next pasted line as its answer and cancelled.
   Fix: README shows init as its own step.

## Mistakes I made, and the rule that prevents each

10. I committed a slice directly on main. (Loop)
    Rule: one branch per slice, created before the first edit. Branch
    protection now enforces it.

11. Test commits reached shared history ("red test", "direct push
    should be refused"). (Harness)
    Rule: gate experiments happen on a throwaway branch that is deleted,
    never on a slice branch.

12. I forgot to turn on branch protection after the CI slice. (Harness)
    Rule: a gate is not done until I have watched it refuse something.

13. I cloned the template's URL instead of creating a repo with
    "Use this template". (Harness)
    Rule: check `git remote -v` before init. The blue container label
    does not identify the repo.

14. A file lost its executable bit (.devcontainer/check.sh). (Harness)
    OPEN
    Fix: add a check to pnpm test:hooks that the scripts are executable.

## Decisions and their reasons

15. Colima instead of Docker Desktop. Docker Desktop does not run on
    macOS 13, and my Mac cannot upgrade. AC-4.1 was changed to match.

16. Commit inside the container, push from the host. node_modules holds
    Linux binaries, and the container has no GitHub credentials by
    design.

17. GitHub is an exit path. It is on the allowlist, so anything the
    agent can read can leave through a push. Shell-command blocking in
    the secrets hook is best effort. The README must say both.

18. AGENTS.md holds only what the agent cannot find in the repo and
    what is true everywhere in it. Rules tied to an event became hooks.

19. The Stop hook allows three red rounds, then lets the agent stop and
    states the failure. One round was too few.

20. Gitleaks runs as a pinned binary, so CI needs no license key and no
    repository secrets.

## What worked on the first real task

21. Discount-code feature in template-test: the agent worked on its own
    branch, added 12 tests, and pnpm verify passed before it tried to
    commit.

## Still to verify

- AC-1.6 with gh signed in on a private repo on a free plan.
- Whether CI agrees with the local gate on the first feature pull
  request.
- The Stop hook's red case during real agent work, not only in the
  manual test.