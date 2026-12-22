export const NUMBER = /\d+(?:\.\d+)?/y;
export const WORD = /[\p{L}_][\p{L}\d_]*/uy;
export const TO_ROOT = /\/(?=[\p{L}\d_[])/uy;
export const TO_PARENTS = /(?:\.\.\/)+(?=[\p{L}\d_[])/uy;
export const PATH_NAME = /[\p{L}\d_]+/uy;
export const CONTEXT_TOKEN = /[@#](?:parent\.)*(?:root\.)?[\p{L}\d_]+/uy;
export const STRING = /"[^"\\]*(?:\\[^][^"\\]*)*"|'[^'\\]*(?:\\[^][^'\\]*)*'/y;
