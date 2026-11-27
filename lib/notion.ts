import { Client } from "@notionhq/client";
import { TITLE_SEPARATOR, joinTitleNumber } from "./title";

export const notionToken = process.env.NOTION_TOKEN;
export const rawDatabaseId = process.env.NOTION_DATABASE_ID;

// Notion のデータベースIDはハイフンあり/なしどちらの貼り方でも受け付ける
export function normalizeDatabaseId(id?: string): string | undefined {
  if (!id) return undefined;
  const clean = id.replace(/[^a-f0-9]/gi, "");
  if (clean.length !== 32) return id;
  return `${clean.slice(0, 8)}-${clean.slice(8, 12)}-${clean.slice(
    12,
    16
  )}-${clean.slice(16, 20)}-${clean.slice(20)}`;
}

export const databaseId = normalizeDatabaseId(rawDatabaseId);
export const hasToken = Boolean(notionToken);

// databases.retrieve の結果からタイトル文字列を得る
export function databaseTitle(db: any): string {
  return (db?.title ?? []).map((t: any) => t.plain_text ?? "").join("") || "データベース";
}

let _client: Client | null = null;
export function getNotion(): Client {
  if (!_client) _client = new Client({ auth: notionToken });
  return _client;
}

export type FieldType = "select" | "multi_select" | "status";

export interface FieldOption {
  name: string;
  color: string;
}

/** グループ化・色分け・タグ変更の対象になる列(select / status / multi_select) */
export interface GroupField {
  name: string;
  type: FieldType;
  /** 単一値(select/status)は UI から値を変更できる */
  editable: boolean;
  options: FieldOption[];
}

/** 編集パネルで直接編集できる列の型 */
export type EditFieldType =
  | "title"
  | "rich_text"
  | "number"
  | "url"
  | "select"
  | "multi_select"
  | "status"
  | "date";

/** 編集可能な値。型ごとに: text系=string / number=number|null / multi_select=string[] */
export type EditValue = string | number | string[] | null;

export interface EditableField {
  name: string;
  type: EditFieldType;
  options?: FieldOption[]; // select / status / multi_select のみ
}

/** 正規化した買い物アイテム。UI はこの形だけを知っていればよい。 */
export interface ShoppingItem {
  id: string;
  title: string;
  done: boolean;
  price: number | null;
  /** URL 型の列(サンプル・Twitter 等)。詳細アコーディオン内に表示する */
  links: { label: string; url: string }[];
  note: string | null;
  /** place型の住所テキスト(読みやすく独立行で表示)。地図はlinksに入れる。 */
  address: string | null;
  /** 列名 → 選択中のオプション名(multi_select は複数) */
  values: Record<string, string[]>;
  /** 上記の役割に当てはまらない列(作者・サークル名など) */
  extra: { name: string; value: string }[];
  /** 編集用の生の値(列名 → 値)。編集パネルの初期値に使う。 */
  edit: Record<string, EditValue>;
  /** 条件付き(要認証)か。チェック式ならチェックあり、選択式なら何か選ばれているとき。 */
  flagged: boolean;
  /** 選択式の条件付き列で選ばれている種類(例: URL・画像)。チェック式なら空。 */
  conditionTypes: string[];
  /** 条件として見せるページのURL(「条件」で始まるURL列) */
  conditionUrl: string | null;
}

export interface ItemsResponse {
  items: ShoppingItem[];
  demo: boolean;
  // 現在表示しているデータベース(切替UI用)
  dbId: string | null;
  dbTitle: string | null;
  doneProp: string | null;
  priceProp: string | null;
  fields: GroupField[];
  defaultGroup: string | null;
  // 完了チェックと連動させる status 列の情報
  statusProp: string | null;
  statusCompleteValue: string | null; // 完了にするときに入れる値(例: 完了)
  statusCompleteValues: string[]; // Complete グループに属する全値
  statusTodoValue: string | null; // 未完了に戻すときの値(例: 未着手)
  // 編集パネル用
  editableFields: EditableField[];
  titleParts: string[]; // タイトルを構成する列(この順に連結)
  titleNumberProp: string | null; // 先頭の列の後ろに「 - 」でつなぐ番号列
  noteProp: string | null;
  urlProps: string[];
  // 条件付き(要認証)の列。選択式ならタグ表示せずバッジで見せる
  conditionProp: string | null;
  conditionUrlProp: string | null;
  error?: string;
}

// ---- 列名の候補(型で判定 + 名前で優先) ----
const DONE_NAMES = ["完了", "購入済", "購入済み", "済", "done", "checked", "bought", "get", "getした"];
// 「条件付き(購入時に要認証)」を示す列の候補(チェックボックス、または種類を選ぶ選択式)
const CONDITIONAL_NAMES = ["条件付き", "条件付", "要認証", "認証", "conditional", "flag"];
// 条件として見せるページのURL列(名前が「条件」「認証」で始まるURL列)
const CONDITION_URL_PREFIXES = ["条件", "認証", "condition"];
const PRICE_NAMES = ["値段", "価格", "金額", "料金", "price", "cost"];
const NOTE_NAMES = ["メモ", "備考", "概要", "note", "notes", "memo", "comment"];
const ADDRESS_NAMES = ["住所", "所在地", "address", "addr", "location"];
// タイトルに連結する列(この順に「 / 」で連結)。タイトル型の列を先頭に置く。
const TITLE_PART_NAMES = ["作者", "サークル名", "名前", "品名", "name", "author", "circle"];
// タイトル列のすぐ後ろに「 - 」でつなぐ番号の列(例: サークル - 21a / 作者 / サークル名)
const TITLE_NUMBER_NAMES = ["番号", "スペース番号", "number", "no"];
const GROUP_PREFERENCE = ["状態", "ステータス", "カテゴリ", "カテゴリー", "分類", "種類", "category", "status"];

function pickByName(
  entries: [string, any][],
  names: string[],
  type: string
): [string, any] | undefined {
  const lower = names.map((n) => n.toLowerCase());
  return entries.find(
    ([name, prop]) => prop.type === type && lower.includes(name.toLowerCase())
  );
}

function firstOfType(entries: [string, any][], type: string): [string, any] | undefined {
  return entries.find(([, prop]) => prop.type === type);
}

function richTextToPlain(rt: any[] | undefined): string {
  if (!rt) return "";
  return rt.map((t) => t.plain_text ?? "").join("");
}

function propToString(prop: any): string {
  switch (prop?.type) {
    case "title":
      return richTextToPlain(prop.title);
    case "rich_text":
      return richTextToPlain(prop.rich_text);
    case "number":
      return prop.number != null ? String(prop.number) : "";
    case "select":
      return prop.select?.name ?? "";
    case "multi_select":
      return (prop.multi_select ?? []).map((s: any) => s.name).join(", ");
    case "status":
      return prop.status?.name ?? "";
    case "checkbox":
      return prop.checkbox ? "✓" : "";
    case "url":
      return prop.url ?? "";
    case "email":
      return prop.email ?? "";
    case "phone_number":
      return prop.phone_number ?? "";
    case "formula":
      return prop.formula?.string ?? (prop.formula?.number != null ? String(prop.formula.number) : "");
    case "date":
      return prop.date?.start ?? "";
    case "people":
      return (prop.people ?? []).map((p: any) => p.name ?? "").join(", ");
    case "place":
      return prop.place?.address ?? prop.place?.name ?? "";
    default:
      return "";
  }
}

// place(場所)型 → Googleマップで開けるURL
function placeToMapUrl(place: any): string | null {
  if (!place) return null;
  const q =
    place.lat != null && place.lon != null
      ? `${place.lat},${place.lon}`
      : place.address ?? place.name ?? "";
  if (!q) return null;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
}

function propToOptionNames(prop: any): string[] {
  switch (prop?.type) {
    case "select":
      return prop.select ? [prop.select.name] : [];
    case "status":
      return prop.status ? [prop.status.name] : [];
    case "multi_select":
      return (prop.multi_select ?? []).map((s: any) => s.name);
    default:
      return [];
  }
}

// 編集パネル用に、各列の生の値を編集しやすい形へ
function propToEditValue(prop: any, type: EditFieldType): EditValue {
  switch (type) {
    case "title":
      return richTextToPlain(prop?.title);
    case "rich_text":
      return richTextToPlain(prop?.rich_text);
    case "number":
      return prop?.number ?? null;
    case "url":
      return prop?.url ?? "";
    case "select":
      return prop?.select?.name ?? "";
    case "status":
      return prop?.status?.name ?? "";
    case "multi_select":
      return (prop?.multi_select ?? []).map((s: any) => s.name);
    case "date":
      return prop?.date?.start ?? "";
    default:
      return "";
  }
}

const EDITABLE_TYPES: EditFieldType[] = [
  "title",
  "rich_text",
  "number",
  "url",
  "select",
  "multi_select",
  "status",
  "date",
];

export interface Schema {
  titleName: string | null;
  /** タイトル列の後ろに「 - 」でつなぐ番号列 */
  titleNumberName: string | null;
  /** タイトルに連結する追加列(タイトル型の後ろに順に連結) */
  titleExtra: string[];
  /** どれも空だったとき最後の頼みにする全 rich_text 列 */
  titleFallbacks: string[];
  doneName: string | null;
  conditionalName: string | null;
  conditionUrlName: string | null;
  priceName: string | null;
  urlNames: string[];
  noteName: string | null;
  addressName: string | null;
  fields: GroupField[];
  defaultGroup: string | null;
  statusProp: string | null;
  statusCompleteValue: string | null;
  statusCompleteValues: string[];
  statusTodoValue: string | null;
  editableFields: EditableField[];
}

/** databases.retrieve の properties から、各役割とグループ用フィールドを推定する。 */
export function buildSchema(properties: Record<string, any>): Schema {
  const entries = Object.entries(properties);

  const titleEntry = firstOfType(entries, "title");
  const doneEntry =
    pickByName(entries, DONE_NAMES, "checkbox") ?? firstOfType(entries, "checkbox");
  // 条件付き(要認証): 名前一致(チェック/選択式)を優先、無ければ done 以外のチェックボックス
  const conditionalEntry =
    pickByName(entries, CONDITIONAL_NAMES, "checkbox") ??
    pickByName(entries, CONDITIONAL_NAMES, "multi_select") ??
    pickByName(entries, CONDITIONAL_NAMES, "select") ??
    entries.find(([n, p]) => p.type === "checkbox" && n !== doneEntry?.[0]);
  const conditionUrlEntry = entries.find(
    ([n, p]) =>
      p.type === "url" &&
      CONDITION_URL_PREFIXES.some((pre) => n.toLowerCase().startsWith(pre))
  );
  const priceEntry =
    pickByName(entries, PRICE_NAMES, "number") ?? firstOfType(entries, "number");
  const urlNames = entries
    .filter(([n, p]) => p.type === "url" && n !== conditionUrlEntry?.[0])
    .map(([n]) => n);
  const noteEntry = pickByName(entries, NOTE_NAMES, "rich_text");
  const addressEntry = pickByName(entries, ADDRESS_NAMES, "rich_text");
  // 番号列: 「<タイトル列名>（番号）」を優先、無ければ候補名のテキスト列
  const titleName = titleEntry?.[0];
  const numberEntry =
    (titleName
      ? pickByName(entries, [`${titleName}（番号）`, `${titleName}(番号)`], "rich_text")
      : undefined) ?? pickByName(entries, TITLE_NUMBER_NAMES, "rich_text");

  const richTexts = entries
    .filter(([, p]) => p.type === "rich_text")
    .map(([n]) => n)
    .filter(
      (n) => n !== noteEntry?.[0] && n !== addressEntry?.[0] && n !== numberEntry?.[0]
    );

  // タイトルに連結する追加列(候補名の順、実在するものだけ)
  const titleExtra = TITLE_PART_NAMES.map((n) =>
    richTexts.find((r) => r.toLowerCase() === n.toLowerCase())
  ).filter((v, i, a): v is string => !!v && a.indexOf(v) === i);

  // どれも空のときの最終フォールバック(全 rich_text)
  const titleFallbacks = richTexts;

  // グループ/色分け/タグ変更に使える列
  const fields: GroupField[] = [];
  for (const [name, prop] of entries) {
    if (prop.type === "select" || prop.type === "status" || prop.type === "multi_select") {
      const rawOptions =
        prop.type === "select"
          ? prop.select?.options
          : prop.type === "status"
          ? prop.status?.options
          : prop.multi_select?.options;
      fields.push({
        name,
        type: prop.type,
        editable: prop.type === "select" || prop.type === "status",
        options: (rawOptions ?? []).map((o: any) => ({
          name: o.name,
          color: o.color ?? "default",
        })),
      });
    }
  }

  // デフォルトのグループ列: 状態/カテゴリ系を優先、無ければ最初の単一値フィールド
  let defaultGroup: string | null = null;
  for (const pref of GROUP_PREFERENCE) {
    const f = fields.find((x) => x.name.toLowerCase() === pref.toLowerCase());
    if (f) {
      defaultGroup = f.name;
      break;
    }
  }
  if (!defaultGroup) {
    defaultGroup =
      fields.find((f) => f.type === "status" || f.type === "select")?.name ??
      fields[0]?.name ??
      null;
  }

  // 編集パネルで直接編集できる列(Notionの列順のまま)
  const editableFields: EditableField[] = [];
  for (const [name, prop] of entries) {
    if (!EDITABLE_TYPES.includes(prop.type)) continue;
    const rawOptions =
      prop.type === "select"
        ? prop.select?.options
        : prop.type === "status"
        ? prop.status?.options
        : prop.type === "multi_select"
        ? prop.multi_select?.options
        : undefined;
    editableFields.push({
      name,
      type: prop.type,
      options: rawOptions
        ? rawOptions.map((o: any) => ({ name: o.name, color: o.color ?? "default" }))
        : undefined,
    });
  }

  // 完了チェックと連動させる status 列(Complete グループを持つもの)を特定
  let statusProp: string | null = null;
  let statusCompleteValue: string | null = null;
  let statusCompleteValues: string[] = [];
  let statusTodoValue: string | null = null;
  for (const [name, prop] of entries) {
    if (prop.type !== "status") continue;
    const groups: any[] = prop.status?.groups ?? [];
    const options: any[] = prop.status?.options ?? [];
    const byId: Record<string, string> = {};
    for (const o of options) byId[o.id] = o.name;
    const complete = groups.find((g) => /complete|完了|done/i.test(g.name));
    if (!complete) continue;
    const todo = groups.find((g) => /to-?do|未着手|未|todo/i.test(g.name));
    statusProp = name;
    statusCompleteValues = (complete.option_ids ?? []).map((i: string) => byId[i]).filter(Boolean);
    statusCompleteValue = statusCompleteValues[0] ?? null;
    statusTodoValue = todo
      ? (todo.option_ids ?? []).map((i: string) => byId[i]).filter(Boolean)[0] ?? null
      : options[0]?.name ?? null;
    break;
  }

  return {
    titleName: titleEntry?.[0] ?? null,
    titleNumberName: numberEntry?.[0] ?? null,
    titleExtra,
    titleFallbacks,
    doneName: doneEntry?.[0] ?? null,
    conditionalName: conditionalEntry?.[0] ?? null,
    conditionUrlName: conditionUrlEntry?.[0] ?? null,
    priceName: priceEntry?.[0] ?? null,
    urlNames,
    noteName: noteEntry?.[0] ?? null,
    addressName: addressEntry?.[0] ?? null,
    fields,
    defaultGroup,
    statusProp,
    statusCompleteValue,
    statusCompleteValues,
    statusTodoValue,
    editableFields,
  };
}

export function normalizePage(page: any, schema: Schema): ShoppingItem {
  const props: Record<string, any> = page.properties ?? {};
  const fieldNames = new Set(schema.fields.map((f) => f.name));

  // タイトル = タイトル列 + 追加列(作者・サークル名…)を順に連結
  const partNames = [schema.titleName, ...schema.titleExtra].filter(Boolean) as string[];
  const parts: string[] = [];
  for (const name of partNames) {
    let v = propToString(props[name]);
    if (name === schema.titleName && schema.titleNumberName) {
      v = joinTitleNumber(v, propToString(props[schema.titleNumberName]));
    }
    if (v) parts.push(v);
  }
  let title = parts.join(TITLE_SEPARATOR);

  let usedFallback: string | null = null;
  if (!title) {
    for (const fb of schema.titleFallbacks) {
      const v = propToString(props[fb]);
      if (v) {
        title = v;
        usedFallback = fb;
        break;
      }
    }
  }
  if (!title) title = "(名称未設定)";

  // タイトルを構成する列と、リンク列・その他役割の列は補足(extra)から除外
  const used = new Set(
    [
      ...partNames,
      schema.titleNumberName,
      ...schema.urlNames,
      schema.doneName,
      schema.conditionalName,
      schema.conditionUrlName,
      schema.priceName,
      schema.noteName,
      schema.addressName,
      usedFallback,
    ].filter(Boolean) as string[]
  );

  const done = schema.doneName ? props[schema.doneName]?.checkbox === true : false;
  const condProp = schema.conditionalName ? props[schema.conditionalName] : undefined;
  const conditionTypes = propToOptionNames(condProp);
  const flagged = condProp?.type === "checkbox" ? condProp.checkbox === true : conditionTypes.length > 0;
  const conditionUrl = schema.conditionUrlName
    ? propToString(props[schema.conditionUrlName]) || null
    : null;

  let price: number | null = null;
  if (schema.priceName) {
    const p = props[schema.priceName];
    if (p?.type === "number" && p.number != null) price = p.number;
  }

  const links: { label: string; url: string }[] = [];
  for (const name of schema.urlNames) {
    const u = propToString(props[name]);
    if (u) links.push({ label: name, url: u });
  }
  // 条件URLも詳細の中に並べる(バッジから直接開けるのとは別に)
  if (conditionUrl) links.push({ label: schema.conditionUrlName!, url: conditionUrl });
  // place(場所)型は地図リンク(列名そのままのラベル)。埋め込み住所は住所列が無い時のフォールバック。
  const placeAddrParts: string[] = [];
  for (const [name, prop] of Object.entries(props)) {
    if (prop?.type === "place") {
      const mapUrl = placeToMapUrl(prop.place);
      if (mapUrl) links.push({ label: name, url: mapUrl });
      const addr = prop.place?.address ?? prop.place?.name ?? "";
      if (addr) placeAddrParts.push(addr);
    }
  }
  // 住所: 専用テキスト列を優先、無ければ place の埋め込み住所
  const addressText = schema.addressName ? propToString(props[schema.addressName]) : "";
  const address = addressText || placeAddrParts.join("\n") || null;
  const note = schema.noteName ? propToString(props[schema.noteName]) || null : null;

  const values: Record<string, string[]> = {};
  for (const f of schema.fields) {
    values[f.name] = propToOptionNames(props[f.name]);
  }

  const extra: { name: string; value: string }[] = [];
  for (const [name, prop] of Object.entries(props)) {
    if (used.has(name) || fieldNames.has(name)) continue;
    if (prop?.type === "place") continue; // 住所は address として別扱い
    const value = propToString(prop);
    if (value) extra.push({ name, value });
  }

  // 編集用の生の値(編集パネルの初期値)
  const edit: Record<string, EditValue> = {};
  for (const f of schema.editableFields) {
    edit[f.name] = propToEditValue(props[f.name], f.type);
  }

  return {
    id: page.id,
    title,
    done,
    price,
    links,
    note,
    address,
    values,
    extra,
    edit,
    flagged,
    conditionTypes,
    conditionUrl,
  };
}
