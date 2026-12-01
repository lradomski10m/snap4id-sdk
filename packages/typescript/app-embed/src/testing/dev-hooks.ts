/**
 * Development hooks as one-shot switches, the way the test host's debug switches work: set a flag, the
 * next matching moment consumes it. Pass to the client as `config.devHooks`; honoured only in development builds.
 */
import { DevHookDecision, type DevHooks } from '../core/config';

export class OneShotDevHooks implements DevHooks {
  /** "Kill after payment": the next succeeded purchase is stored and no result is sent. */
  killAfterPayment = false;
  /** "Drop next completion": the next job.completed is ignored. */
  dropNextCompletion = false;

  constructor(private readonly onChange: () => void = () => undefined) {}

  afterPurchaseRecorded(): 'continue' | 'halt' {
    if (!this.killAfterPayment) return DevHookDecision.continue;
    this.killAfterPayment = false;
    this.onChange();
    return DevHookDecision.halt;
  }

  beforeCompletion(): 'continue' | 'drop' {
    if (!this.dropNextCompletion) return DevHookDecision.continue;
    this.dropNextCompletion = false;
    this.onChange();
    return DevHookDecision.drop;
  }
}
