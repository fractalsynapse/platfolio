import { catalog } from '../../../viewer/catalog/index.ts';
import {appendNewReferences} from './new-references.ts';
import assert from 'node:assert/strict';

// New team routes and the separate public catalog. Require unchanged gateway
// output on both sides of the link migration, at every size and in both themes.
const [, ,prior,out]=process.argv;
assert.ok(prior && out && prior!==out);
const screens=Object.keys(catalog.screens).filter(k=>/^managed-app-(team-tree(seed|dx)-(listing|release)|hub-marketplace)$/.test(k));
assert.equal(screens.length,5);
appendNewReferences(prior,out,screens,'Separate the managed public marketplace from private listings and release details. Paired captures match across the link migration.');
