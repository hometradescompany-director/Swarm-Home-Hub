# Windows storage future lab proposal (Slice F)

Status: **proposal only; not implemented and not authorized for execution.**

This document preserves the final PR #534 slice without turning it into a
physical-storage capability.

## Permitted future shape

A separately reviewed lab may create a disposable VHDX only inside an isolated
Windows virtual machine dedicated to storage-format experiments. The target
must be identified by an explicit allowlisted virtual-disk identity. The lab
must have no pass-through physical disk, raw disk handle, host attachment,
boot/system/recovery partition, or host volume access.

Before execution, all of the following evidence gates are required:

1. A target-specific authorization names one disposable VHDX identity, one VM,
   and one bounded experiment window.
2. A verified backup/export of the VM and its disposable lab data exists.
3. An independent reviewer confirms the target allowlist and restore evidence.
4. The reviewed procedure proves that host, boot, system and recovery disks
   cannot satisfy the target selector.
5. The lab run has an explicit expected exit, interruption behavior and
   no-auto-retry policy.
6. The operator has a tested rollback that discards only lab-created artifacts
   and restores the isolated VM from the verified export.
7. The resulting receipt is marked experimental and cannot be promoted into
   Atlas evidence or authority without a separate contract review.

## Excluded operations

This proposal does not implement or authorize:

- physical or host partitioning;
- formatting, mounting or resizing;
- boot-record or firmware changes;
- kernel drivers or privileged service installation;
- automatic target discovery followed by mutation;
- wildcard, path-glob, serial-guess or volume-letter targeting;
- unattended retry after uncertainty or identity mismatch;
- network retrieval of credentials or targets;
- deployment into production nodes.

If the VM, target identity, backup, export, allowlist or restore proof is
ambiguous, the correct outcome is refusal with no storage mutation. Any future
implementation must arrive as a separately authorized and independently
reviewed change, with a recovery plan specific to the exact lab target.
