import { defaults, definitions, policySchema, resolutionMissing } from './qualification';
import { mergeCustomFields } from './customFields';
import * as repo from '../repositories/customFieldRepository';

jest.mock('../repositories/customFieldRepository', () => ({ list: jest.fn() }));
const selected = { ad_category: 'Access', ad_subcategory: 'Sign-in', ad_item: 'MFA' };

beforeEach(() => { (repo.list as jest.Mock).mockResolvedValue(definitions(defaults)); });

test('managed classification validates a merged path and clears dependent values', async () => {
  expect(await mergeCustomFields(selected, { ad_category: 'Devices' })).toEqual({ ad_category: 'Devices' });
  expect(await mergeCustomFields(selected, { ad_category: null })).toEqual({});
  expect(await mergeCustomFields(selected, { ad_subcategory: 'Permissions' }))
    .toEqual({ ad_category: 'Access', ad_subcategory: 'Permissions' });
  expect(await mergeCustomFields(null, selected)).toEqual(selected);
  expect(await mergeCustomFields(selected, { ad_type: 'Incident' })).toEqual({ ...selected, ad_type: 'Incident' });
  await expect(mergeCustomFields(selected, { ad_subcategory: 'Mobile' })).rejects.toThrow('subcategory');
  await expect(mergeCustomFields(null, { ad_item: 'MFA' })).rejects.toThrow('item');
  await expect(mergeCustomFields(selected, { ad_item: 'Sync' })).rejects.toThrow('item');
});

test('optional triage, configurable resolution, unique and bounded options', () => {
  const strict = { ...defaults, requireOnResolve: true };
  expect(resolutionMissing(null, defaults)).toBe(false);
  expect(resolutionMissing(selected, strict)).toBe(true);
  expect(resolutionMissing({ ...selected, ad_resolution: 'Fixed' }, strict)).toBe(false);
  expect(policySchema.safeParse({ ...defaults, paths: [...defaults.paths, defaults.paths[0]] }).success).toBe(false);
  expect(policySchema.safeParse({ ...defaults, types: ['Foo', ' foo '] }).success).toBe(false);
  expect(policySchema.safeParse({ ...defaults, resolutions: [] }).success).toBe(false);
});
