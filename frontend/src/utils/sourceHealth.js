// 29.12: the front page said «работают 20 из 22» while «Данные» said «с
// перебоями 5 из 22»: one counted a partial source as working, the other as
// trouble. Both now ask this function.
export const sourceIssues = sources =>
  (Array.isArray(sources) ? sources : []).filter(x => x?.state === 'error' || x?.state === 'partial');
