type Choice = { contactId: string; score: number };

export function matchStaffingLineup(options: ReadonlyArray<ReadonlyArray<Choice>>): Array<string | null> {
  const roleCount = options.length;
  if (!roleCount) return [];
  // With N roles, a choice ranked below the first N can always be exchanged
  // for an unused, no-worse choice in that role's top N.
  const choices = options.map(row => row.slice(0, roleCount));
  const contactIds = [...new Set(choices.flatMap(row => row.map(item => item.contactId)))];
  const columnCount = contactIds.length + roleCount;
  const scores = choices.map(row => new Map(row.map(({ contactId, score }) => [contactId, score])));
  const allScores = choices.flatMap(row => row.map(item => item.score));
  const highest = Math.max(0, ...allScores);
  const lowest = Math.min(0, ...allScores);
  const openCost = (highest - lowest + 1) * (roleCount + 1);
  const unavailableCost = openCost * (roleCount + 1);
  const costs = scores.map(row => contactIds.map(id => row.has(id) ? highest - row.get(id)! : unavailableCost));

  // Rectangular Hungarian assignment. One dummy column per role allows it to
  // remain open. Those columns cost more than every real score could gain.
  const rolePotential = new Float64Array(roleCount + 1);
  const columnPotential = new Float64Array(columnCount + 1);
  const roleForColumn = new Int32Array(columnCount + 1);
  const previousColumn = new Int32Array(columnCount + 1);
  for (let role = 1; role <= roleCount; role++) {
    roleForColumn[0] = role;
    const distance = new Float64Array(columnCount + 1).fill(Infinity);
    const visited = new Uint8Array(columnCount + 1);
    let currentColumn = 0;
    do {
      visited[currentColumn] = 1;
      const currentRole = roleForColumn[currentColumn];
      let nextColumn = 0;
      let adjustment = Infinity;
      for (let column = 1; column <= columnCount; column++) {
        if (visited[column]) continue;
        const cost = costs[currentRole - 1][column - 1] ?? openCost;
        const adjusted = cost - rolePotential[currentRole] - columnPotential[column];
        if (adjusted < distance[column]) {
          distance[column] = adjusted;
          previousColumn[column] = currentColumn;
        }
        if (distance[column] < adjustment) {
          adjustment = distance[column];
          nextColumn = column;
        }
      }
      for (let column = 0; column <= columnCount; column++) {
        if (visited[column]) {
          rolePotential[roleForColumn[column]] += adjustment;
          columnPotential[column] -= adjustment;
        } else {
          distance[column] -= adjustment;
        }
      }
      currentColumn = nextColumn;
    } while (roleForColumn[currentColumn] !== 0);

    while (currentColumn !== 0) {
      const previous = previousColumn[currentColumn];
      roleForColumn[currentColumn] = roleForColumn[previous];
      currentColumn = previous;
    }
  }
  const lineup = new Array<string | null>(roleCount).fill(null);
  contactIds.forEach((contact, column) => {
    const role = roleForColumn[column + 1] - 1;
    if (role >= 0 && scores[role].has(contact)) lineup[role] = contact;
  });
  return lineup;
}
