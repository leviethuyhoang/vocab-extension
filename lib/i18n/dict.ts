/** Kiểu cho file bản dịch: đủ mọi khoá của bản gốc `T`, được thêm khoá "<khoá>_one" (số ít). */
export type Dict<T> = { [K in keyof T]: string } & { [k: `${string}_one`]: string };
