import { describe, expect, it } from 'vitest';
import { generateTestsForGaps } from './testGenerator';
import type { TestGap } from '../types';

const gap = (over: Partial<TestGap>): TestGap => ({
  id: 'g', severity: 'high', confidence: 0.9, category: 'no_test', title: 'No test evidence: x', description: '', filePath: 'src/x.ts',
  reason: '', evidence: [], existingTests: [], recommendedTests: ['should return the total', 'should reject bad input'], ...over,
});

describe('generated tests', () => {
  it('never contains an assertion that passes without checking anything', () => {
    for (const framework of ['vitest', 'jest', 'mocha', 'node-test'] as const) {
      const [test] = generateTestsForGaps([gap({ symbolName: 'total' })], framework);
      expect(test.content).not.toMatch(/toBe\(true\)|assert\.ok\(true\)/);
      expect(test.content).toMatch(framework === 'mocha' ? /it\("should return the total"\);/ : /it\.todo\("should return the total"\)/);
    }
    const [py] = generateTestsForGaps([gap({ filePath: 'src/shop/cart.py', symbolName: 'total' })], 'pytest');
    expect(py.content).not.toContain('assert True');
    expect(py.content).toContain('from shop.cart import total');
  });

  it('follows the layout the repository already uses', () => {
    const place = (tests: string[], filePath = 'src/orders/total.ts'): string => generateTestsForGaps([gap({ filePath, symbolName: 'total' })], 'vitest', tests)[0].filePath;
    expect(place([])).toBe('src/orders/total.test.ts');
    expect(place(['src/users/find.spec.ts'])).toBe('src/orders/total.spec.ts');
    expect(place(['src/users/__tests__/find.test.ts'])).toBe('src/orders/__tests__/total.test.ts');
    expect(place(['tests/unit/users/find.test.ts'])).toBe('tests/orders/total.test.ts');
    // A monorepo: the closest package decides
    expect(place(['web/src/a.test.ts', 'api/tests/b.spec.ts'], 'api/src/orders/total.ts')).toBe('api/tests/orders/total.spec.ts');
  });

  it('imports the file from wherever the test ends up', () => {
    const [test] = generateTestsForGaps([gap({ filePath: 'src/orders/total.ts', symbolName: 'total' })], 'vitest', ['tests/users/find.test.ts']);
    expect(test.content).toContain("import { total } from '../../src/orders/total';");
  });

  it('escapes quotes and backslashes in PHP strings', () => {
    const tricky = gap({ filePath: 'app/Billing.php', symbolName: 'Billing.pay', recommendedTests: ["should not trust App\\User's input\\"] });
    const [pest] = generateTestsForGaps([tricky], 'pest');
    expect(pest.content).toContain("test('should not trust App\\\\User\\'s input\\\\')->todo();");
    const [unit] = generateTestsForGaps([tricky], 'phpunit');
    expect(unit.content).toContain("markTestIncomplete('TODO: should not trust App\\\\User\\'s input\\\\');");
  });

  it('writes idiomatic skeletons for Go, Java, and Rust, and nothing for unknown languages', () => {
    const [go] = generateTestsForGaps([gap({ filePath: 'internal/cart/total.go', symbolName: 'Total' })], 'go-test');
    expect(go).toMatchObject({ filePath: 'internal/cart/total_test.go', framework: 'go-test' });
    expect(go.content).toContain('package cart');
    expect(go.content).toContain('func TestTotal(t *testing.T) {');
    const [java] = generateTestsForGaps([gap({ filePath: 'src/main/java/shop/Cart.java', symbolName: 'Cart.total' })], 'junit');
    expect(java.filePath).toBe('src/test/java/shop/CartTest.java');
    expect(java.content).toContain('void shouldReturnTheTotal()');
    expect(generateTestsForGaps([gap({ filePath: 'src/lib.rs' })], 'cargo-test')[0].content).toContain('#[ignore = "TODO: should return the total"]');
    expect(generateTestsForGaps([gap({ filePath: 'lib/cart.ex' })], 'unknown')).toEqual([]);
  });
});
