/**
 * 国家相关常量（由 shared 统一维护）
 */
export {
  COUNTRY_CHINESE_NAMES,
  POPULAR_COUNTRIES_MOBILE,
  getCountryChineseName,
} from '@/shared/constants/countries'

/**
 * 地区排除名单
 * TMDB configuration/getCountries 返回 245 个英文地区，其中部分为无人居住的领地
 * 或已撤销的历史国家代码。这里仅排除这些无效条目，保留 IR、IS、CU、EG 等真实影视产区。
 */
export const EXCLUDED_COUNTRY_CODES: readonly string[] = ['AQ', 'BV', 'GS', 'HM', 'TF', 'UM', 'AN', 'CS', 'DD', 'SU', 'YU']
