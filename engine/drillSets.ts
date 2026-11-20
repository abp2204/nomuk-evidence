// Prerequisite and transfer relationships used by the evidence engine.
export const SKILL_PREREQ_MAP: Record<string, string[]> = {
  // Fractions
  same_denom_add: ['fraction_compare'],
  unlike_denom_add: ['same_denom_add', 'fraction_compare'],
  fraction_sub: ['same_denom_add', 'fraction_compare'],
  fraction_mul: ['fraction_of_number', 'fraction_compare'],
  fraction_div: ['fraction_mul', 'fraction_compare'],
  mixed_numbers: ['unlike_denom_add', 'fraction_sub'],
  fraction_of_number: ['fraction_compare', 'multi_digit_mul'],
  // Decimals & Percents
  percent_change: ['percent_of_number', 'decimal_arithmetic'],
  discount_tip: ['percent_of_number', 'percent_change'],
  percent_of_number: ['decimal_arithmetic', 'fraction_decimal_convert'],
  // Pre-Algebra
  one_step_eq: ['multi_digit_add', 'multi_digit_mul'],
  two_step_eq: ['one_step_eq', 'substitution'],
  substitution: ['order_of_operations', 'one_step_eq'],
  inequalities: ['one_step_eq', 'two_step_eq'],
  // Word Problems
  multi_step: ['ratio_proportion', 'money_percent'],
  money_percent: ['percent_of_number', 'percent_change'],
  ratio_proportion: ['fraction_of_number', 'multi_digit_mul'],
  rate_time: ['multi_digit_mul', 'long_division'],
  // Geometry
  area_rect: ['multi_digit_mul'],
  area_triangle: ['area_rect', 'multi_digit_mul'],
  perimeter: ['multi_digit_add', 'multi_digit_mul'],
  pythagorean: ['area_rect', 'area_triangle'],
  area_circle: ['area_rect', 'circumference'],
  // Number Theory
  lcm: ['prime_factorization', 'gcf'],
  gcf: ['prime_factorization', 'divisibility'],
}

/**
 * Transfer / application subskills per subskill — adjacent skills that exercise
 * the same structural understanding in a new context. Drives the "2" transfer
 * bucket of the 2-3-2-1 drill formula.
 */
export const SKILL_TRANSFER_MAP: Record<string, string[]> = {
  // Fractions
  same_denom_add: ['unlike_denom_add', 'fraction_of_number'],
  unlike_denom_add: ['mixed_numbers', 'fraction_of_number'],
  fraction_sub: ['mixed_numbers', 'unlike_denom_add'],
  fraction_mul: ['fraction_div', 'fraction_of_number'],
  fraction_div: ['fraction_mul', 'mixed_numbers'],
  mixed_numbers: ['unlike_denom_add', 'fraction_of_number'],
  fraction_compare: ['unlike_denom_add', 'fraction_of_number'],
  fraction_of_number: ['percent_of_number', 'ratio_proportion'],
  // Decimals & Percents
  decimal_arithmetic: ['percent_of_number', 'fraction_decimal_convert'],
  percent_change: ['discount_tip', 'money_percent'],
  discount_tip: ['percent_change', 'money_percent'],
  percent_of_number: ['percent_change', 'discount_tip'],
  // Pre-Algebra
  two_step_eq: ['inequalities', 'multi_step'],
  one_step_eq: ['two_step_eq', 'substitution'],
  substitution: ['two_step_eq', 'percent_as_algebra'],
  // Word Problems
  multi_step: ['money_percent', 'ratio_proportion'],
  money_percent: ['discount_tip', 'multi_step'],
  ratio_proportion: ['rate_time', 'fraction_of_number'],
  rate_time: ['ratio_proportion', 'multi_step'],
  // Geometry
  area_rect: ['area_triangle', 'perimeter'],
  area_triangle: ['area_rect', 'pythagorean'],
  perimeter: ['area_rect', 'circumference'],
  pythagorean: ['coordinate_distance', 'volume'],
  area_circle: ['circumference', 'volume'],
  // Number Theory
  lcm: ['unlike_denom_add', 'remainders'],
  gcf: ['lcm', 'factor_count'],
}
