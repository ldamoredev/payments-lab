import 'reflect-metadata';

import { Injectable, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';

/**
 * Guards the toolchain, not the product.
 *
 * NestJS resolves constructor dependencies by reading `design:paramtypes`, which
 * only exists if the compiler emitted decorator metadata. Vite 8 transforms
 * TypeScript with Oxc by default, and Oxc strips decorators without emitting
 * that metadata — so DI silently resolves to `Object` and every injected
 * dependency becomes undefined.
 *
 * The failure mode is nasty: it does not appear until the first class with a
 * real constructor dependency, which is S2. This test makes the toolchain break
 * here instead of in the middle of a domain slice.
 */
@Injectable()
class Dependency {
  readonly marker = 'resolved';
}

@Injectable()
class Consumer {
  constructor(readonly dependency: Dependency) {}
}

@Module({ providers: [Dependency, Consumer] })
class DiTestModule {}

describe('decorator metadata', () => {
  it('emits design:paramtypes so Nest can resolve constructor injection', async () => {
    const paramTypes: unknown = Reflect.getMetadata('design:paramtypes', Consumer);

    expect(paramTypes).toEqual([Dependency]);
  });

  it('actually injects the dependency at runtime', async () => {
    const moduleRef = await Test.createTestingModule({ imports: [DiTestModule] }).compile();

    const consumer = moduleRef.get(Consumer);

    expect(consumer.dependency).toBeInstanceOf(Dependency);
    expect(consumer.dependency.marker).toBe('resolved');
  });
});
