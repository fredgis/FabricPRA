import {
  canonicalHash,
  checkTarget,
  currentGenerator,
  definitionKey,
  deployment,
  errorText,
  normalize,
  notebookRevision,
  pendingFields,
  pendingFor,
  pendingRequests,
  receiptHash,
  receiptStatus,
  reconcilePending,
  validatePlan,
} from './model';
import { notebook } from './notebook';
import {
  cleanupEligible,
  exerciseId,
  expiredEvidence,
  resumeEligible,
  retryEligible,
} from './recoveryEvidence';
import type { Deployment, Gateway, Plan, Run, Selection, Target } from './types';

export interface CleanupReview {
  readonly job: string;
  readonly exercise: string;
  readonly hash: string;
  readonly revision: string;
}

export class PlanCommands {
  private active = false;
  private reviewed?: CleanupReview;
  constructor(private gateway: Gateway) {}

  private async exclusive<T>(plan: Plan, fn: () => Promise<T>) {
    if (this.active) throw new Error('Another plan update is pending. Wait for confirmation.');
    if (!this.gateway.context.canWrite) throw new Error('Read-only plan.');
    if (this.gateway.context.canExecute === false) throw new Error('No permission to run notebooks.');
    validatePlan(plan, this.gateway.context);
    this.active = true;
    try {
      const permissions = await this.gateway.refreshPermissions?.();
      if (permissions && (!permissions.canWrite || permissions.canExecute === false))
        throw new Error('Permission changed. Reload before continuing.');
      if ((await this.gateway.load()).revision !== plan.revision)
        throw new Error('Plan changed. Reload before continuing.');
      return await fn();
    } finally {
      this.active = false;
    }
  }

  private async link(plan: Plan, spec: Deployment) {
    const existing = plan.notebooks.find((b) => b.signature === spec.signature);
    if (existing) return { plan, book: existing };
    const item = await this.gateway.deploy(spec, notebook(spec, plan.itemId, plan.workspaceId));
    const book = { ...spec, ...item };
    try {
      return { plan: await this.gateway.save({ ...plan, notebooks: [book, ...plan.notebooks] }), book };
    } catch {
      throw new Error(
        `${book.name} deployed, link not confirmed. Reload and deploy the same configuration to recover the link.`
      );
    }
  }

  private async submit(plan: Plan, book: Deployment, save: (p: Plan) => void) {
    if (pendingFor(plan, book.id))
      throw new Error('This notebook already has a pending request. Refresh its history.');
    const others = pendingRequests(plan);
    const pending = { notebookId: book.id, requested: new Date().toISOString() };
    const reserved = await this.gateway.save({ ...plan, ...pendingFields([...others, pending]) });
    save(reserved);
    try {
      const result = await this.gateway.run(book);
      if (result.instanceId)
        save(
          await this.gateway.save({
            ...reserved,
            ...pendingFields([...others, { ...pending, instanceId: result.instanceId }]),
          })
        );
      return result;
    } catch (e) {
      throw new Error(
        `${errorText(e)} Check the job history before clearing the request. No automatic retry.`
      );
    }
  }

  deploy(plan: Plan) {
    return this.exclusive(plan, async () => {
      const spec = await deployment(plan);
      const existing = plan.notebooks.find((b) => b.signature === spec.signature);
      if (existing) await this.gateway.verifyCode?.(existing);
      const selected = { ...plan, destination: normalize(plan.destination) };
      if (existing) return { plan: await this.gateway.save(selected), book: existing };
      return this.link(selected, spec);
    });
  }

  updateNotebook(plan: Plan, selected: Deployment, selection: Selection) {
    return this.exclusive(plan, async () => {
      const before = plan.notebooks.find(
        (b) => b.id === selected.id && b.signature === selected.signature && !b.restore && !b.retry
      );
      if (!before || before.workspaceId !== plan.workspaceId)
        throw new Error('Choose a linked backup notebook.');
      if (pendingFor(plan, before.id))
        throw new Error('This notebook has a pending request. Refresh before editing.');
      const draft = { ...plan, sources: selection.sources, destination: normalize(selection.destination) };
      const spec = await deployment(draft);
      if (plan.notebooks.some((b) => b.signature === spec.signature))
        throw new Error('This configuration is already deployed.');
      const after = { ...spec, id: before.id, name: before.name };
      const follows =
        definitionKey(plan) ===
        definitionKey({ ...plan, sources: before.sources, destination: before.destination });
      const next: Plan = {
        ...(follows ? draft : plan),
        notebooks: plan.notebooks.map((b) => (b.id === before.id ? after : b)),
        previousNotebooks: [
          before,
          ...(plan.previousNotebooks ?? []).filter(
            (b) => b.id !== before.id || b.signature !== after.signature
          ),
        ],
      };
      validatePlan(next, this.gateway.context);
      const latest = await this.gateway.load();
      if (
        latest.revision !== plan.revision ||
        (await canonicalHash(latest.notebooks)) !== (await canonicalHash(plan.notebooks))
      )
        throw new Error('The notebook links changed. Reload before editing.');
      await this.gateway.replaceNotebook(before, after);
      try {
        return await this.gateway.save(next);
      } catch {
        const saved = await this.gateway.load().catch(() => undefined);
        if (
          saved?.notebooks.some((b) => b.id === after.id && b.signature === after.signature) &&
          notebookRevision(saved, before.id, before.signature)
        )
          return saved;
        throw new Error(
          'Fabric updated the notebook but the plan was not confirmed. Retry the same update to reconcile the link.'
        );
      }
    });
  }

  execute(plan: Plan, save: (p: Plan) => void, linked?: Deployment) {
    return this.exclusive(plan, async () => {
      if (linked) {
        const book = plan.notebooks.find(
          (n) => n.id === linked.id && n.signature === linked.signature && !n.restore && !n.retry
        );
        if (!book) throw new Error('Only linked backup notebooks can run directly.');
        return this.submit(plan, book, save);
      }
      const deploymentInfo = await this.link(
        { ...plan, destination: normalize(plan.destination) },
        await deployment(plan)
      );
      save(deploymentInfo.plan);
      return this.submit(deploymentInfo.plan, deploymentInfo.book, save);
    });
  }

  private async current(plan: Plan, requested: Run) {
    const persisted = await this.gateway.load();
    if (
      persisted.revision !== plan.revision ||
      (await canonicalHash(persisted.notebooks)) !== (await canonicalHash(plan.notebooks))
    )
      throw new Error('The linked notebooks changed. Reload first.');
    const history = await this.gateway.inventory(persisted, {
      refreshEvidence: true,
      includeSchedules: false,
    });
    if (pendingFor(reconcilePending(persisted, history.runs), requested.book.id))
      throw new Error('Review the pending request before continuing.');
    const run = history.runs.find((r) => r.id === requested.id && r.book.id === requested.book.id);
    const link = notebookRevision(persisted, requested.book.id, requested.book.signature);
    if (
      !link ||
      !run ||
      history.staleBooks?.includes(link.id) ||
      run.status !== requested.status ||
      run.receipt?.hash !== requested.receipt?.hash ||
      (run.receipt && (await canonicalHash(run.receipt)) !== (await canonicalHash(requested.receipt))) ||
      (await canonicalHash(link)) !== (await canonicalHash(requested.book)) ||
      (await canonicalHash(link)) !== (await canonicalHash(run.book))
    )
      throw new Error('Execution evidence changed or is unavailable. Refresh before continuing.');
    if (link.restore) {
      const exercise = exerciseId(link.restore);
      const attempts = plan.notebooks.filter((b) => b.restore && exerciseId(b.restore) === exercise);
      const incomplete = attempts.some(
        (b) =>
          history.staleBooks?.includes(b.id) ||
          (history.notebookStates && history.notebookStates[b.id] !== 'available')
      );
      if (
        incomplete ||
        attempts[0]?.id !== link.id ||
        history.runs.some(
          (r) =>
            r.book.restore &&
            exerciseId(r.book.restore) === exercise &&
            (['running', 'queued'].includes(r.status) ||
              (r.id !== run.id && Date.parse(r.started) >= Date.parse(run.started)))
        )
      )
        throw new Error('Review the latest attempt for this exercise.');
    }
    if (run.receipt) {
      const { hash, ...body } = run.receipt;
      if (receiptStatus(run.receipt, link, plan.itemId) !== run.status || (await receiptHash(body)) !== hash)
        throw new Error('Invalid execution receipt.');
    }
    return run;
  }

  private async retrySpec(plan: Plan, requested: Run) {
    const run = await this.current(plan, requested);
    const { receipt, book } = run;
    if (
      !receipt ||
      !retryEligible(run) ||
      !this.gateway.verifyRetry ||
      expiredEvidence(run, this.gateway.sampleTime ?? Date.now())
    )
      throw new Error('Versions are unavailable. Start a full backup.');
    try {
      await this.gateway.verifyRetry(run);
    } catch (e) {
      throw new Error(`${errorText(e)} Start a full backup if the recorded versions are unavailable.`);
    }
    return deployment({ ...plan, sources: book.sources, destination: book.destination }, undefined, 'named', {
      generator: currentGenerator,
      retry: { point: receipt.point, digest: receipt.hash, signature: book.signature },
    });
  }

  reviewRetry(plan: Plan, run: Run) {
    return this.exclusive(plan, () => this.retrySpec(plan, run));
  }

  retry(plan: Plan, run: Run, preview: Deployment, save: (p: Plan) => void) {
    return this.exclusive(plan, async () => {
      const spec = await this.retrySpec(plan, run);
      if (!preview.retry || preview.signature !== spec.signature)
        throw new Error('The retry scope changed. Review it again.');
      const linked = await this.link(plan, spec);
      save(linked.plan);
      return this.submit(linked.plan, linked.book, save);
    });
  }

  async simulate(plan: Plan, run: Run, target: Target, attempt: string = crypto.randomUUID(), prior?: Run) {
    checkTarget(plan, target);
    const proof = run.receipt;
    const link = notebookRevision(plan, run.book.id, run.book.signature);
    if (
      !proof ||
      run.status !== 'verified' ||
      run.book.restore ||
      !link ||
      (await canonicalHash(link)) !== (await canonicalHash(run.book)) ||
      expiredEvidence(run, this.gateway.sampleTime ?? Date.now()) ||
      receiptStatus(proof, run.book, plan.itemId) !== 'verified'
    )
      throw new Error('Choose a verified backup.');
    const { hash, ...body } = proof;
    if ((await receiptHash(body)) !== hash) throw new Error('Invalid recovery point receipt.');
    const previous = prior && (await this.current(plan, prior));
    const original = previous?.book.restore;
    if (
      previous &&
      (!original ||
        !resumeEligible(previous) ||
        original.point !== proof.point ||
        original.digest !== proof.hash ||
        (await canonicalHash(original.target)) !== (await canonicalHash(target)))
    )
      throw new Error('A resumed exercise must use the original point and target.');
    const checkpoints = await this.gateway.verifyRestore(run, target, attempt, previous);
    if (previous && !checkpoints) throw new Error('Cannot verify the original test journal.');
    return deployment(
      { ...plan, sources: run.book.sources, destination: run.book.destination },
      {
        target,
        point: proof.point,
        digest: proof.hash,
        attempt,
        ...(original && checkpoints
          ? {
              confirmedAt: original.confirmedAt,
              resume: { exercise: exerciseId(original), checkpoints },
            }
          : {}),
      },
      run.book.layout ?? 'indexed',
      { generator: currentGenerator }
    );
  }

  restore(plan: Plan, run: Run, preview: Deployment, save: (p: Plan) => void, previous?: Run) {
    const confirmedAt = new Date(this.gateway.sampleTime ?? Date.now()).toISOString();
    return this.exclusive(plan, async () => {
      if (pendingFor(plan, previous?.book.id ?? run.book.id))
        throw new Error('Review the pending request for this notebook first.');
      if (!preview.restore) throw new Error('Simulate the restore first.');
      const { target, attempt } = preview.restore;
      const checked = await this.simulate(plan, run, target, attempt, previous);
      if (
        !checked.restore ||
        checked.signature !== preview.signature ||
        plan.notebooks.some((b) => b.restore?.attempt === attempt)
      )
        throw new Error('This simulation is stale. Start a new one.');
      const spec = await deployment(
        { ...plan, sources: checked.sources, destination: checked.destination },
        { ...checked.restore, confirmedAt: checked.restore.confirmedAt ?? confirmedAt },
        checked.layout ?? 'indexed',
        checked
      );
      const linked = await this.link(plan, spec);
      save(linked.plan);
      return this.submit(linked.plan, linked.book, save);
    });
  }

  reviewCleanup(plan: Plan, selected: Run) {
    return this.exclusive(plan, async () => {
      this.reviewed = undefined;
      const run = await this.current(plan, selected);
      if (!this.gateway.cleanupTest || !run.book.restore || !run.receipt || !cleanupEligible(run))
        throw new Error('Only journaled test output can be removed.');
      await this.gateway.cleanupTest(run);
      this.reviewed = Object.freeze({
        job: run.id,
        exercise: exerciseId(run.book.restore),
        hash: run.receipt.hash,
        revision: plan.revision,
      });
      return this.reviewed;
    });
  }

  cleanup(plan: Plan, selected: Run, review: CleanupReview, confirmedExercise: string) {
    return this.exclusive(plan, async () => {
      if (
        !review ||
        this.reviewed !== review ||
        review.revision !== plan.revision ||
        review.exercise !== confirmedExercise ||
        review.job !== selected.id ||
        !this.gateway.cleanupTest
      )
        throw new Error('Review the test results and confirm the exact exercise ID.');
      this.reviewed = undefined;
      const run = await this.current(plan, selected);
      if (
        !run.book.restore ||
        exerciseId(run.book.restore) !== confirmedExercise ||
        run.receipt?.hash !== review.hash ||
        !cleanupEligible(run)
      )
        throw new Error('The exercise changed.');
      await this.gateway.cleanupTest(run, confirmedExercise);
    });
  }
}
