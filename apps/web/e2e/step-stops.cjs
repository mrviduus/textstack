// A Babel plugin for a run under a debugger ("Debug Test" in VS Code). It puts a `debugger` statement before
// each `await step(…)` of a spec, at the line of the step. So the scenario stops before each Given / When /
// Then step, and the editor shows that step. playwright.config.ts turns it on.
module.exports = ({ types: t }) => {
  const isStep = (node) => t.isAwaitExpression(node) && t.isCallExpression(node.argument)
    && t.isIdentifier(node.argument.callee, { name: 'step' })
  const stopBefore = (path) => {
    const stop = t.debuggerStatement()
    stop.loc = path.node.loc
    stop.start = path.node.start
    stop.end = path.node.end
    path.insertBefore(stop)
  }
  return {
    name: 'scenario-step-stops',
    visitor: {
      // await step('When …', …)
      ExpressionStatement(path) { if (isStep(path.node.expression)) stopBefore(path) },
      // const word = await step('When …', …)
      VariableDeclaration(path) { if (path.node.declarations.some((d) => isStep(d.init))) stopBefore(path) },
    },
  }
}
