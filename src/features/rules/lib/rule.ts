import type { Rule } from '../../../shared/types';
import { normalizeTemplate } from '../../template/model/template';
export function normalizeRule(rule: Rule): Rule {
  const unique = (values: number[]) => [...new Set(values.filter(n => Number.isInteger(n) && n >= 0 && n <= 8))].sort();
  const template = rule.template === undefined ? undefined : normalizeTemplate(rule.template);
  return {
    birth: unique(rule.birth),
    survive: unique(rule.survive),
    boundary: rule.boundary,
    ...(template ? { template } : rule.template === null ? { template: null } : {}),
  };
}
export function ruleLabel(rule: Rule): string {
  return `B${rule.birth.join('')}/S${rule.survive.join('')}`;
}
export function toggleCount(rule: Rule, field: 'birth' | 'survive', count: number): Rule {
  const values = rule[field];
  return normalizeRule({ ...rule, [field]: values.includes(count) ? values.filter(n => n !== count) : [...values, count] });
}
/** 是否处于有向远邻模板模式 */
export function isTemplateRule(rule: Rule): boolean {
  return normalizeTemplate(rule.template) !== null;
}
