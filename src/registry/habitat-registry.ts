import type { Habitat } from "../domain/habitat.js";
import type { HabitatId } from "../domain/residence.js";

export interface HabitatRegistry {
  get(id: HabitatId): Promise<Habitat | null>;
  put(habitat: Habitat): Promise<void>;
  list(): Promise<readonly Habitat[]>;
}

export interface InsertOnlyHabitatRegistry extends HabitatRegistry {
  /** Atomically insert a habitat only when its ID is absent. */
  putIfAbsent(habitat: Habitat): Promise<boolean>;
}

export class InMemoryHabitatRegistry implements InsertOnlyHabitatRegistry {
  #habitats = new Map<HabitatId, Habitat>();

  async get(id: HabitatId): Promise<Habitat | null> {
    return this.#habitats.get(id) ?? null;
  }

  async put(habitat: Habitat): Promise<void> {
    this.#habitats.set(habitat.id, Object.freeze({ ...habitat }));
  }

  async putIfAbsent(habitat: Habitat): Promise<boolean> {
    if (this.#habitats.has(habitat.id)) return false;
    this.#habitats.set(habitat.id, Object.freeze({ ...habitat }));
    return true;
  }

  async list(): Promise<readonly Habitat[]> {
    return [...this.#habitats.values()];
  }
}
