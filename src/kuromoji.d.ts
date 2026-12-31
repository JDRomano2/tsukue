// Minimal types for the parts of kuromoji (https://github.com/takuyaa/kuromoji.js) used here.
// We import its Tokenizer and dictionary classes directly and load the dictionary files ourselves,
// because kuromoji's own browser loader depends on Node's `path` module, which Vite doesn't provide.

declare module 'kuromoji/src/Tokenizer.js' {
  export interface IpadicToken {
    surface_form: string;
    basic_form: string;
    pos: string;
    pos_detail_1: string;
    pos_detail_2: string;
    conjugated_type: string;
    conjugated_form: string;
    reading?: string;
  }
  export default class Tokenizer {
    constructor(dic: unknown);
    tokenize(text: string): IpadicToken[];
  }
}

declare module 'kuromoji/src/dict/DynamicDictionaries.js' {
  export default class DynamicDictionaries {
    token_info_dictionary: {
      loadDictionary(tokenInfo: Uint8Array): unknown;
      loadPosVector(pos: Uint8Array): unknown;
      /** Surface-form id -> token ids. Only ever read as `target_map[id]`. */
      target_map: Record<number, ArrayLike<number> | undefined>;
    };
    loadTrie(base: Int32Array, check: Int32Array): this;
    loadConnectionCosts(cc: Int16Array): this;
    loadUnknownDictionaries(
      unk: Uint8Array,
      unkPos: Uint8Array,
      unkMap: Uint8Array,
      catMap: Uint8Array,
      compatCatMap: Uint32Array,
      invokeDef: Uint8Array,
    ): this;
  }
}
