import { checkTarget, deployment, errorText, normalize, receiptStatus, validatePlan } from './model';
import { notebook } from './notebook';
import type { Deployment, Gateway, Plan, Run, Target } from './types';

export class PlanCommands {
  private active = false;
  constructor(private gateway: Gateway) {}

  private async exclusive<T>(plan: Plan, intent: 'deploy' | 'run', fn: () => Promise<T>) {
    if (this.active || (intent === 'run' && plan.pending))
      throw new Error('Review the pending execution before starting another one.');
    if (!this.gateway.context.canWrite) throw new Error('Read-only plan.');
    validatePlan(plan, this.gateway.context);
    this.active = true;
    try {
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
    const pending = { notebookId: book.id, requested: new Date().toISOString() };
    const reserved = await this.gateway.save({ ...plan, pending });
    save(reserved);
    try {
      const result = await this.gateway.run(book);
      if (result.instanceId)
        save(
          await this.gateway.save({ ...reserved, pending: { ...pending, instanceId: result.instanceId } })
        );
      return result;
    } catch (e) {
      throw new Error(
        `${errorText(e)} Check the job history before clearing the request. No automatic retry.`
      );
    }
  }

  deploy(plan: Plan) {
    return this.exclusive(plan, 'deploy', async () => {
      const spec = await deployment(plan);
      const existing = plan.notebooks.find((b) => b.signature === spec.signature);
      if (existing) await this.gateway.verifyCode?.(existing);
      const selected = { ...plan, destination: normalize(plan.destination) };
      if (existing) return { plan: await this.gateway.save(selected), book: existing };
      return this.link(selected, spec);
    });
  }

  execute(plan: Plan, save: (p: Plan) => void, linked?: Deployment) {
    return this.exclusive(plan, 'run', async () => {
      if (linked) {
        const book = plan.notebooks.find((n) => n.id === linked.id && !n.restore);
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

  async simulate(plan: Plan, run: Run, target: Target, attempt: string = crypto.randomUUID()) {
    checkTarget(plan, target);
    const proof = run.receipt;
    if (
      !proof ||
      run.status !== 'verified' ||
      run.book.restore ||
      !plan.notebooks.some((b) => b.id === run.book.id && b.signature === run.book.signature) ||
      receiptStatus(proof, run.book, plan.itemId) !== 'verified'
    )
      throw new Error('Choose a verified backup.');
    await this.gateway.verifyRestore(run, target, attempt);
    return deployment(
      { ...plan, sources: run.book.sources, destination: run.book.destination },
      { target, point: proof.point, digest: proof.hash, attempt },
      run.book.layout ?? 'indexed'
    );
  }

  restore(plan: Plan, run: Run, preview: Deployment, save: (p: Plan) => void) {
    return this.exclusive(plan, 'run', async () => {
      if (!preview.restore) throw new Error('Simulate the restore first.');
      const spec = await this.simulate(plan, run, preview.restore.target, preview.restore.attempt);
      if (spec.signature !== preview.signature || plan.notebooks.some((b) => b.signature === spec.signature))
        throw new Error('This simulation is stale. Start a new one.');
      const linked = await this.link(plan, spec);
      save(linked.plan);
      return this.submit(linked.plan, linked.book, save);
    });
  }
}
