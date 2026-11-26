// タイトルの組み立て(サーバーと画面の両方で使うので、Notionの部品に依存しない形で置く)

export const TITLE_SEPARATOR = " / ";
const TITLE_NUMBER_SEPARATOR = " - ";

/** タイトル列と番号を「サークル - 番号」の形にまとめる(番号が空なら区切りごと省く) */
export function joinTitleNumber(title: string, num: string): string {
  return num ? `${title}${TITLE_NUMBER_SEPARATOR}${num}` : title;
}
