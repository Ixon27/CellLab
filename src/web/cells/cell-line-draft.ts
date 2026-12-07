import type { CellLineDto } from '../../shared/cell-line';

type LineForm = Pick<
  CellLineDto,
  | 'name'
  | 'species'
  | 'tissue'
  | 'disease'
  | 'category'
  | 'sex'
  | 'growthMode'
  | 'sourceBank'
  | 'catalogNo'
  | 'providerUrl'
  | 'providers'
  | 'doublingTime'
  | 'caution'
  | 'biosafety'
  | 'maxPassage'
  | 'stockCellsPerMl'
  | 'passageCellsPerCm2'
  | 'tags'
  | 'notes'
  | 'synonyms'
  | 'cellosaurusAc'
>;

const emptyLine: LineForm = {
  name: '',
  species: null,
  tissue: null,
  disease: null,
  category: null,
  sex: null,
  growthMode: 'adherent',
  sourceBank: null,
  catalogNo: null,
  providerUrl: null,
  providers: [],
  doublingTime: null,
  caution: null,
  biosafety: null,
  maxPassage: null,
  stockCellsPerMl: null,
  passageCellsPerCm2: null,
  tags: [],
  notes: '',
  synonyms: [],
  cellosaurusAc: null,
};

export type LineFormFields = Omit<LineForm, 'tags' | 'synonyms'> & { tags: string; synonyms: string };
export interface CellLineDraft {
  value: LineFormFields;
  baseline: LineFormFields;
  tags: string[];
  synonyms: string[];
}

export function createCellLineDraft(source?: Partial<LineForm>): CellLineDraft {
  const {
    name, species, tissue, disease, category, sex, growthMode, sourceBank, catalogNo, providerUrl, providers,
    doublingTime, caution, biosafety, maxPassage, stockCellsPerMl, passageCellsPerCm2, tags, notes, synonyms, cellosaurusAc,
  } = { ...emptyLine, ...source };
  const value: LineFormFields = {
    name, species, tissue, disease, category, sex, growthMode, sourceBank, catalogNo, providerUrl, providers,
    doublingTime, caution, biosafety, maxPassage, stockCellsPerMl, passageCellsPerCm2, notes, cellosaurusAc,
    tags: tags.join(', '), synonyms: synonyms.join(', '),
  };
  return { value, baseline: value, tags, synonyms };
}

export function hasCellLineChanges(draft: CellLineDraft): boolean {
  const { value, baseline } = draft;
  for (const key of Object.keys(baseline) as (keyof LineFormFields)[]) {
    const before = baseline[key];
    const after = value[key];
    if (!Object.is(before ?? '', after ?? '')) return true;
  }
  return false;
}

function parseList(text: string): string[] {
  return text.split(',').map(value => value.trim()).filter(Boolean);
}

export function cellLinePayload(draft: CellLineDraft): LineForm | null {
  const { value, baseline } = draft;
  const name = value.name.trim();
  if (!name) return null;
  return {
    ...value,
    name,
    tags: value.tags === baseline.tags ? draft.tags : parseList(value.tags),
    synonyms: value.synonyms === baseline.synonyms ? draft.synonyms : parseList(value.synonyms),
  };
}
