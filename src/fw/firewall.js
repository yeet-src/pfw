/* The firewall: one PfwVm on the service's interfaces, and the policies it
 * is enforcing, each in its place. The only module that touches the kernel
 * side.
 */
import { PfwVm } from "pfw-core/loader";

import { Census } from "#/fw/census.js";
import { withPrograms } from "#/fw/counted.js";
import { Knobs } from "#/fw/knobs.js";
import { Offenders } from "#/fw/offenders.js";
import { DEFAULT, FIRST } from "#/fw/place.js";
import { Rates } from "#/fw/rates.js";
import { Ruleset } from "#/fw/ruleset.js";
import { Scopes, scoped, scopedKnob } from "#/fw/scopes.js";
import { Trial } from "#/fw/trial.js";
import { MISSING, Waiting } from "#/fw/waiting.js";

// The counters of `PfwVm.stats()` a report carries.
const COUNTERS = ["seen", "passed", "dropped", "rsts", "bans", "faults"];

export class Firewall {
  #vm;
  #makeVm;
  #interfaces;
  #waiting = new Waiting();
  #startedAt = null;
  #rules = Ruleset.EMPTY;
  // place spec -> when what is there was put there
  #since = new Map();

  #object;
  #base;
  #knobs;
  #scopes = new Scopes();
  #shadow;
  #rates = new Rates();
  #offenders = new Offenders();
  #census = new Census();

  // The policies before the last change; undefined until there has been one.
  #previous;
  #trial = new Trial((before) => this.#lapse(before));
  #lapsedAt = null;

  // `missing` are names the host has no interface for yet. `makeVm` is the
  // tests', which have no kernel.
  constructor({ interfaces, missing = [], object, base, knobs, shadow = false, census = null, makeVm = (options) => new PfwVm(options) }) {
    if (census?.sources?.length) this.#census.set(census.sources, census.mark ?? null);
    this.#knobs = new Knobs(knobs);
    this.#shadow = Boolean(shadow);
    this.#object = object;
    this.#base = base;
    this.#makeVm = makeVm;
    this.#interfaces = interfaces;
    for (const name of missing) this.#waiting.add({ name, index: null }, MISSING);
    this.#vm = this.#vmOn(interfaces);
  }

  // No interfaces, no VM: a PfwVm always owns at least one hook.
  #vmOn(interfaces) {
    if (interfaces.length === 0) return null;
    const vm = this.#makeVm({ iface: interfaces.map((i) => i.index), object: this.#object, base: this.#base });
    // The VM tells of a verdict only where the policy logged: see offenders.js.
    vm.onVerdict((event) => this.#offenders.note(event, { would: this.#shadow }));
    // Copies a tap policy sends, for the census: see census.js.
    vm.onSample((sample) => this.#census.note(sample));
    return vm;
  }

  get interfaces() {
    return this.#interfaces;
  }

  // Every interface it should be on, attached or not: what a restart comes
  // back to, and what a route may name.
  get wanted() {
    return [...this.#interfaces, ...this.#waiting.interfaces];
  }

  get waiting() {
    return this.#waiting;
  }

  get rules() {
    return this.#rules;
  }

  // The default: the policy of every packet no route claims.
  get policy() {
    return this.#rules.default;
  }

  /* Attached with no policy: everything passes until one is applied.
   *
   * `patient` is for a firewall that has run before. An interface that will
   * not be taken is then waited for, and the firewall comes up on the others,
   * or on none: it answers and says so, where one that failed to start could
   * say nothing. `retry` tries again.
   */
  async start({ patient = false } = {}) {
    try {
      await this.#startVm();
    } catch (error) {
      if (!patient) throw error;
      await this.#startOnWhatIsTaken(error);
    }
    this.#startedAt = Date.now();
  }

  /* They were refused together, with `error`. The first that is taken alone
   * filters from then on, while the rest are tried beside it: each try loads
   * the engine, which can take seconds. If every one but the last is taken,
   * the last is the one refused, and is not tried again to learn it.
   */
  async #startOnWhatIsTaken(error) {
    const asked = this.#interfaces;
    const more = [];
    let isOneRefused = false;
    this.#interfaces = [];
    this.#vm = null;

    for (const iface of asked) {
      if (iface === asked.at(-1) && !isOneRefused) this.#waiting.add(iface, error);
      else if (this.#interfaces.length === 0) isOneRefused = !(await this.#startOn(iface)) || isOneRefused;
      else if (await this.#isTaken(iface)) more.push(iface);
      else isOneRefused = true;
    }
    if (more.length > 0) await this.attach([...this.#interfaces, ...more]);
  }

  async #startOn(iface) {
    this.#vm = this.#vmOn([iface]);
    try {
      await this.#startVm();
      this.#interfaces = [iface];
      return true;
    } catch (error) {
      this.#vm = null;
      this.#waiting.add(iface, error);
      return false;
    }
  }

  // Whether the kernel takes pfw on `iface`, found by trying it on a VM of
  // its own: the one filtering elsewhere is not disturbed.
  async #isTaken(iface) {
    const vm = this.#vmOn([iface]);
    try {
      await vm.start();
    } catch (error) {
      this.#waiting.add(iface, error);
      return false;
    }
    await vm.stop();
    return true;
  }

  /* Tries the interfaces waited for, given the host's as they are now, and
   * attaches to the ones that are taken. Returns those.
   */
  async retry(known) {
    const taken = [];
    for (const iface of this.#waiting.interfaces) {
      iface.index = known.find(({ name }) => name === iface.name)?.index ?? null;
      if (iface.index === null) this.#waiting.add(iface, MISSING);
      else if (await this.#isTaken(iface)) taken.push(iface);
    }
    if (taken.length > 0) await this.attach([...this.#interfaces, ...taken]);
    return taken;
  }

  // A VM starts out enforcing, whatever the one before it was doing, and
  // with every knob slot free.
  async #startVm() {
    this.#scopes = new Scopes();
    await this.#vm?.start();
    if (this.#shadow) await this.#vm?.setShadow(true);
  }

  get shadow() {
    return this.#shadow;
  }

  /* Shadow mode is a dry run: the policy decides and counts as usual, and
   * every packet passes. It is the firewall's, not a policy's, so it holds
   * across `apply`.
   */
  async setShadow(on) {
    this.#lapsedAt = null;
    this.#shadow = on;
    await this.#vm?.setShadow(on);
  }

  async stop() {
    await this.#vm?.stop();
    this.#startedAt = null;
    this.#rules = Ruleset.EMPTY;
    this.#since.clear();
  }

  /* Moves the firewall to `interfaces`, which may be none: it then holds no
   * hook and filters nothing, and keeps its policies for when it is attached
   * again. The hooks are released before the new ones are taken, since the
   * two sets may overlap, so flows, bans and counters start over. If the
   * new ones cannot be taken, it goes back to where it was.
   *
   * `waiting` are the interfaces it still waits for, of those it did.
   */
  async attach(asked, waiting = this.#waiting.interfaces) {
    const interfaces = asked.map((iface) => this.#waiting.known(iface));
    const still = waiting.filter((w) => !interfaces.some((i) => i.name === w.name));
    const stranded = this.#rules.routes.find(({ route }) => route.iface && ![...interfaces, ...still].some((i) => i.name === route.iface.name));
    if (stranded) throw new Error(`The route ${stranded.route.label} is for ${stranded.route.iface.name}: clear it before detaching`);

    const isSame = interfaces.length === this.#interfaces.length && interfaces.every((i) => this.#interfaces.includes(i));
    if (isSame) return this.#waiting.keep((iface) => still.includes(iface));

    const was = this.#vm;
    await was?.stop();

    try {
      this.#vm = this.#vmOn(interfaces);
      await this.#startVm();
      this.#interfaces = interfaces;
      this.#waiting.keep((iface) => still.includes(iface));
    } catch (error) {
      this.#vm = was;
      await this.#startVm();
      await this.#enforceOnVm();
      throw error;
    }

    await this.#enforceOnVm();
  }

  // A new VM holds nothing: every policy goes back to its place.
  async #enforceOnVm() {
    for (const [place, value] of this.#rules.changesFrom(Ruleset.EMPTY)) await this.#put(place, value);
  }

  /* One place in the kernel made to hold `value`, in the form
   * `Ruleset.put` takes it. Each is an atomic swap: flows and bans survive,
   * and the rule counts of that place start over.
   */
  async #put(place, value) {
    if (!this.#vm) return;
    // A route for an interface still waited for goes in once it is attached.
    if (place.route?.iface && !this.#interfaces.some((i) => i.name === place.route.iface.name)) return;

    if (place.kind === FIRST.kind) {
      const chain = value.map((policy) => this.#forVm(policy));
      await this.#vm.first(chain.length > 0 ? chain.map(({ program }) => program) : null, chain.map(({ options }) => options));
    } else if (place.kind === DEFAULT.kind) {
      // Standing bans still apply once the default is cleared.
      if (value) await this.#vm.apply(this.#forVm(value).program, { ...this.#forVm(value).options, shadow: this.#shadow });
      else await this.#vm.clear();
    } else if (value) await this.#vm.route(place.route.match, this.#forVm(value).program, this.#forVm(value).options);
    else await this.#vm.unroute(place.route.match);
  }

  // `policy` as the VM is handed it: its knobs its own, and each with a value.
  #forVm(policy) {
    return scoped(this.#scopes.of(policy.key), policy, this.#knobs.of(policy));
  }

  /* Moves the kernel from the policies in place to `next`, a place at a
   * time. If one cannot be put, the ones already moved go back: half a
   * change is neither what was asked for nor what was there.
   */
  async #move(next) {
    const from = this.#rules;

    try {
      for (const [place, value] of next.changesFrom(from)) {
        await this.#put(place, value);
        this.#rules = this.#rules.put(place, value);
        this.#since.set(place.spec, Date.now());
      }
    } catch (error) {
      for (const [place, value] of from.changesFrom(this.#rules)) {
        await this.#put(place, value).catch((failure) => console.log(`pfw: ${place.label} could not be put back: ${failure?.message ?? failure}`));
      }
      this.#rules = from;
      throw error;
    } finally {
      // Only now: a policy that left kept its scope until the ones that came had theirs.
      this.#scopes.keep(this.inPlace.map((policy) => policy.key));
    }
  }

  async #change(next) {
    const before = this.#rules;
    await this.#move(next);
    this.#lapsedAt = null;
    this.#previous = before;
  }

  get knobs() {
    return this.#knobs;
  }

  // The policies in place, one of each whatever its revision or its places.
  get inPlace() {
    return [...new Map(this.#rules.entries().map(({ policy }) => [policy.key, policy])).values()];
  }

  // Whether `policy` is in place, whatever its revision.
  isInPlace(policy) {
    return this.inPlace.some((p) => p.key === policy.key);
  }

  /* A knob of a policy in place changes on the next packet, with no reload.
   * The slot is the one the policy in place gave it, which a later revision
   * may number otherwise.
   */
  async #push(policy, { knob, value }) {
    const live = this.inPlace.find((p) => p.key === policy.key);
    const name = this.#vm && live ? scopedKnob(this.#scopes.of(live.key), live, knob) : null;
    if (name === null) return;

    if (knob.kind === "number") await this.#vm.setKnob(name, value);
    else await this.#vm.setKnobStr(name, value);
  }

  async setKnob(policy, name, raw) {
    await this.#push(policy, this.#knobs.set(policy, name, raw));
  }

  async unsetKnob(policy, name) {
    await this.#push(policy, this.#knobs.unset(policy, name));
  }

  // Puts `policy` at `place`, beside whatever is in the other places.
  async enforce(policy, place = DEFAULT) {
    await this.#change(this.#rules.with(place, policy));
  }

  // Empties `place`, or every place; it stays attached.
  async clear(place = null) {
    await this.#change(place ? this.#rules.without(place) : Ruleset.EMPTY);
  }

  // What a trial goes back to: the policies, what their knobs are set to
  // and whether they only rehearse.
  snapshot() {
    return { rules: this.#rules, shadow: this.#shadow, knobs: this.#knobs.toJSON() };
  }

  // What a restart should come back to: a change on trial is not kept.
  get settled() {
    return this.#trial.before ?? this.snapshot();
  }

  get previous() {
    return this.#previous;
  }

  // The policies `rollback` returns to, as a restart left them.
  remember(rules) {
    this.#previous = rules;
  }

  // Into shadow before the policies change and out of it after, so nothing
  // is blocked on the way that neither state would block.
  async #restore({ rules, shadow, knobs }) {
    if (shadow) await this.setShadow(true);
    await this.#change(rules);
    await this.#restoreKnobs(knobs);
    if (!shadow) await this.setShadow(false);
  }

  /* The knobs as `saved` had them. The policies were put back with the
   * values of the change being undone, so each knob in place that differs
   * is handed to the kernel again.
   */
  async #restoreKnobs(saved) {
    const undone = this.#knobs;
    this.#knobs = new Knobs(saved);

    for (const policy of this.inPlace) {
      const was = undone.of(policy);
      const changed = this.#knobs.of(policy).filter((knob, slot) => knob.value !== was[slot].value);
      for (const knob of changed) await this.#push(policy, { knob, value: knob.value });
    }
  }

  /* Puts what was just changed on trial for `ms`: at the deadline the
   * firewall goes back to `before`, the snapshot taken ahead of the change,
   * unless `confirm` comes first.
   */
  tryFor(ms, before) {
    this.#trial.begin(before, ms);
  }

  get trial() {
    return this.#trial;
  }

  // Keeps what is on trial. False when nothing was.
  confirm() {
    return this.#trial.end() !== null;
  }

  async #lapse(before) {
    await this.#restore(before).catch((error) => console.log(`pfw: could not go back after the trial: ${error?.message ?? error}`));
    this.#lapsedAt = Date.now();
    console.log("pfw: the trial was not confirmed: back to what was running before it");
  }

  /* Undoes the last change of policy. With a trial pending, that is the
   * trial, now. Otherwise the policies in place before it come back, and
   * these become the ones before, so a second rollback returns.
   */
  async rollback() {
    const before = this.#trial.end();
    if (before) return this.#restore(before);
    if (this.#previous === undefined) throw new Error("There is nothing to roll back to");
    return this.#change(this.#previous);
  }

  // One sample of the counters, for the speeds. Called once a second.
  async sample() {
    if (!this.#vm) return this.#rates.reset();
    this.#rates.push(await this.stats(), Date.now());
  }

  // Which attacks arrive that nothing in place stops.
  get census() {
    return this.#census;
  }

  get rates() {
    return this.#rates;
  }

  // The sources the policies stopped, of those they logged.
  get offenders() {
    return this.#offenders.list();
  }

  // Attached to nothing, there is nothing to count.
  async stats() {
    return withPrograms(this.#vm ? await this.#vm.stats() : { shadow: this.#shadow, rules: {} }, this.#rules);
  }

  // `policy` is the default; `policies` is every one in place, it included.
  status() {
    const policies = this.#rules.entries().map(({ at, place, policy }) =>
      ({ at, place: place.kind, ...this.#describe(policy), applied_at: this.#since.get(place.spec) ?? null }));

    return {
      running: this.#startedAt !== null,
      started_at: this.#startedAt,
      interfaces: this.#interfaces,
      waiting: this.#waiting.report(),
      policy: policies.find((p) => p.place === DEFAULT.kind) ?? null,
      policies,
      on_trial: this.#trial.pending,
    };
  }

  // A policy with its knobs as they are set for it.
  #describe(policy) {
    return { ...policy.describe(), knobs: this.#knobs.of(policy) };
  }

  // The status with the counters a person reads beside it.
  async report(stats = null) {
    stats ??= await this.stats();
    const counters = Object.fromEntries(COUNTERS.map((key) => [key, stats[key] ?? 0n]));
    return {
      ...this.status(),
      shadow: this.#shadow,
      shadowed: stats.shadowed ?? 0n,
      counters,
      rules: stats.rules,
      programs: stats.programs,
      trial: this.#trial.pending ? { until: this.#trial.until } : null,
      lapsed_at: this.#lapsedAt,
      previous: this.#previous?.entries().map(({ at, policy }) => ({ at, name: policy.name })) ?? null,
    };
  }
}
