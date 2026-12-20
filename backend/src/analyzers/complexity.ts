import { Node, SyntaxKind } from 'ts-morph';

// Cyclomatic complexity (McCabe): 1 + one for every place control flow can branch.
// Nested functions are measured on their own, so a callback never inflates its parent.

const BRANCH_KINDS = new Set<SyntaxKind>([
  SyntaxKind.IfStatement,
  SyntaxKind.ConditionalExpression,
  SyntaxKind.ForStatement,
  SyntaxKind.ForInStatement,
  SyntaxKind.ForOfStatement,
  SyntaxKind.WhileStatement,
  SyntaxKind.DoStatement,
  SyntaxKind.CaseClause,
  SyntaxKind.CatchClause,
]);
const LOGICAL_OPERATORS = new Set<SyntaxKind>([
  SyntaxKind.AmpersandAmpersandToken,
  SyntaxKind.BarBarToken,
  SyntaxKind.QuestionQuestionToken,
]);
const FUNCTION_KINDS = new Set<SyntaxKind>([
  SyntaxKind.FunctionDeclaration,
  SyntaxKind.FunctionExpression,
  SyntaxKind.ArrowFunction,
  SyntaxKind.MethodDeclaration,
  SyntaxKind.Constructor,
  SyntaxKind.GetAccessor,
  SyntaxKind.SetAccessor,
]);

/** Cyclomatic complexity of one function-like node, excluding the functions nested inside it. */
export function cyclomaticComplexity(fn: Node): number {
  let complexity = 1;
  const visit = (node: Node): void => {
    node.forEachChild((child) => {
      const kind = child.getKind();
      if (FUNCTION_KINDS.has(kind)) return; // measured separately
      if (BRANCH_KINDS.has(kind)) complexity++;
      else if (kind === SyntaxKind.BinaryExpression) {
        const op = child.asKindOrThrow(SyntaxKind.BinaryExpression).getOperatorToken().getKind();
        if (LOGICAL_OPERATORS.has(op)) complexity++;
      }
      visit(child);
    });
  };
  visit(fn);
  return complexity;
}

/** Functions above this are hard to test exhaustively; McCabe's own threshold is 10. */
export const COMPLEX_FUNCTION = 15;
