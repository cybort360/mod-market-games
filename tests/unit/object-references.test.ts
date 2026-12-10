import { test } from 'node:test';
import assert from 'node:assert/strict';
import { objectReferences } from '../../src/client/studio/object-references.ts';
import { blankSpec } from '../../src/client/studio/project.ts';

test('deletion protection includes bindings and both market node types', () => {
  const spec = blankSpec('city', 'Creator');
  spec.rules = [{ target: 'hazard', object: 'my.volatility', low: 0, high: 100 }];
  spec.graph = { nodes: [
    { id: 'market1', type: 'market', params: { object: 'my.volatility' }, position: { x: 0, y: 0 } },
    { id: 'change1', type: 'marketChange', params: { object: 'my.volatility' }, position: { x: 0, y: 0 } },
    { id: 'other', type: 'market', params: { object: 'mo.solana.price' }, position: { x: 0, y: 0 } },
  ], edges: [] };
  assert.equal(objectReferences(spec, 'my.volatility').length, 3);
  assert.deepEqual(objectReferences(spec, 'my.volatility').flatMap(r => r.node ? [r.node] : []), ['market1', 'change1']);
  assert.deepEqual(objectReferences(spec, 'my.unused'), []);
});

test('validation links resolve compiler IDs, schema indexes, and edge targets', async () => {
  const { validationNode } = await import('../../src/client/studio/validation-node.ts');
  const spec = blankSpec('city', 'Creator');
  spec.graph = { nodes: [
    { id: 'input1', type: 'constant', params: { value: 1 }, position: { x: 0, y: 0 } },
    { id: 'target1', type: 'threshold', params: {}, position: { x: 300, y: 0 } },
  ], edges: [{ id: 'edge1', from: { node: 'input1', port: 'value' }, to: { node: 'target1', port: 'in' } }] };
  assert.equal(validationNode(spec, 'graph.nodes.target1'), 'target1');
  assert.equal(validationNode(spec, 'graph.nodes.1.params.value'), 'target1');
  assert.equal(validationNode(spec, 'graph.edges.edge1'), 'target1');
  assert.equal(validationNode(spec, 'graph.edges.0.to.port'), 'target1');
  assert.equal(validationNode(spec, 'graph.nodes.missing'), null);
  assert.equal(validationNode(spec, 'title'), null);
});
