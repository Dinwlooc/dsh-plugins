export function createHarness(label) {
    let pass = 0; let fail = 0; const failures = [];
    const check = (name, condition, detail) => {
        if (condition) { pass += 1; console.log('PASS [' + label + '] ' + name); }
        else { fail += 1; failures.push(name); console.log('FAIL [' + label + '] ' + name + (detail === undefined ? '' : ' ' + detail)); }
    };
    return { label, check, summary: () => ({ label, pass, fail, failures }) };
}
export function printResult(summary) {
    console.log('RESULT budget-officer ' + summary.label + ': pass=' + summary.pass + ' fail=' + summary.fail);
}
