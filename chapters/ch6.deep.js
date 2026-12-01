// Chapter 6 deep dive, part 1 (hook + why partition, key ranges, hashing, hot spots,
// secondary indexes). Part 2 (rebalancing and request routing) lives in ch6.deep2.js.
// Authoring guide: docs/AUTHORING.md
DDIA.registerDeepDive("ch6", {
  hook: `<p>Picture a smart-thermostat startup. The company is made up, but the numbers are typical. Its 200,000 devices each report a reading every minute. That's about 3,300 writes a second. The key starts with the timestamp, and each node takes one of the day's four 6-hour ranges. Node 1 gets 00:00–05:59, node 2 gets 06:00–11:59, and so on.</p>
<p>At 14:00 the dashboard shows node 3 at 100% CPU. The other three are nearly idle: every thermostat writes to "now", and "now" lives on one node. The team switches to hashing the key and the writes even out. But the "this thermostat, last 2 hours" page now asks all four nodes and waits for the slowest.</p>
<p>Then the business doubles and the team adds a fifth node. They switch from <code>mod 4</code> to <code>hash(key) mod 5</code>. About <strong>80% of all readings</strong> start moving at once.</p>
<p>Cutting data into pieces is easy. Can you keep the load even, answer the queries that matter from one piece, and move only what you must as you grow? That's the hard part, and it's what this chapter is about. Each section fixes one of the startup's failures. You'll pick a key, deal with uneven load (skew), index by something other than the key, rebalance the data, and find the right node.</p>`,
  sections: [
    // ------------------------------------------------------------------
    {
      id: "why-partition",
      title: "Why one machine eventually stops being enough",
      kicker: "Motivation",
      concepts: ["partition", "partitioning-and-replication"],
      blocks: [
        { type: "callout", tone: "insight", title: "In plain words", html: `<p>When one machine can't keep up, making copies still leaves every copy doing all the writes. Split the records across machines instead, and use each record's key to tell you where to look for it.</p>` },
        {
          type: "problem",
          title: "One machine, one ceiling",
          html: `<p>Picture an orders database on a single Postgres primary. The example is made up, but the numbers are typical. It holds 8 TB on a 10 TB volume and handles 25,000 writes per second. The CPU is at 85%, and the biggest instance your cloud provider sells is perhaps twice as big. A bigger machine buys you a year, not a solution.</p>
<p>Read replicas don't help here. Each stores all 8 TB and replays all 25,000 writes per second. Replication (Chapter 5) gives you more read capacity and better availability. It doesn't increase how much data you can store or how fast you can write it.</p>
<p>Very large single databases are also harder to run. Notion described Postgres VACUUM stalling on its single database before sharding. Figma has written about vacuum becoming a reliability risk on multi-terabyte tables.</p>
<p>You need to split the data, but both obvious splits have a catch. Place new records randomly and you get perfect balance, but a lookup has to ask every node. Split customers A–M onto node 1 and N–Z onto node 2, and you can find every record. But the two halves almost never have the same amount of data or traffic.</p>`,
        },
        {
          type: "idea",
          html: `<p>Give every record exactly <strong>one home partition</strong>. Pick it with a <strong>deterministic function of its key</strong>: the same key always gives the same result. Choose a function that spreads data and queries evenly. Then any component can work out where a key lives without asking around.</p>`,
        },
        {
          type: "text",
          html: `<h3>One home per record</h3>
<p>A <strong>partition</strong> is a slice of the data. Each record belongs to exactly one slice, whether it's a row, a document or a key-value pair. Each partition behaves like a small database and can live on its own machine. Some operations still touch several partitions. Much of this chapter is about keeping those operations rare and cheap.</p>
<p>Almost every system has its own word for a partition. MongoDB, Elasticsearch and SolrCloud say <em>shard</em>. HBase says <em>region</em> and Bigtable says <em>tablet</em>. Couchbase says <em>vBucket</em> and Riak says <em>vnode</em>. Spanner calls its key ranges <em>splits</em>.</p>
<p>Cassandra places data by token ranges, which it calls vnodes. Confusingly, it uses <em>partition</em> for something smaller: the rows that share one partition key. Kafka's topic partitions are slices of a log (Chapter 11). A <strong>network partition</strong> is a communication failure (Chapter 8). Same word, unrelated idea.</p>
<p>The goal is to spread <em>both</em> data and query load evenly. Get it right and 10 nodes store 10 times as much as one. They can also handle roughly 10 times the reads and writes for queries that touch a single partition.</p>
<p>Get it wrong and you have <strong>skew</strong>: some partitions hold more data or receive more requests than others. The extreme case is a <strong>hot spot</strong>, a partition taking a disproportionate share of the load. With bad enough skew, 10 nodes deliver the throughput of one while nine sit idle.</p>
<h3>Why the key tells you where to look</h3>
<p>Random placement gives you perfect balance but costs you <strong>addressability</strong>: the key can't tell you where to look. Every lookup has to ask all nodes. If placement is a deterministic function of the key, a client library, routing proxy or database can find <code>user:77</code> with one request. The next two sections show the usual choices: keep keys in sorted ranges, or hash them.</p>`,
        },
        {
          type: "diagram",
          title: "Random placement versus placement by key",
          svg: `<style>.dd-diagram-body svg.ch6d-n{display:none!important}@media (max-width:600px){.dd-diagram-body svg.ch6d-w{display:none!important}.dd-diagram-body svg.ch6d-n{display:block!important}}</style><svg class="ch6d-w" viewBox="0 0 640 220" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Left: a client must ask all four nodes for user 77 because records were placed randomly. Right: the client computes f(user:77) = N3 and sends one request to node 3.">
  <defs>
    <marker id="c6d-addr-bad" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" style="fill: var(--viz-bad)"/></marker>
    <marker id="c6d-addr-ok" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" style="fill: var(--viz-ok)"/></marker>
  </defs>
  <rect x="8" y="8" width="304" height="204" rx="10" style="fill: var(--viz-panel); stroke: var(--viz-line)"/>
  <rect x="328" y="8" width="304" height="204" rx="10" style="fill: var(--viz-panel); stroke: var(--viz-line)"/>
  <text x="160" y="32" font-size="13" font-weight="600" text-anchor="middle">Random placement</text>
  <text x="480" y="32" font-size="13" font-weight="600" text-anchor="middle">Placement = f(key)</text>
  <rect x="30" y="46" width="90" height="30" rx="6" style="fill: var(--viz-c6-soft); stroke: var(--viz-c6)"/>
  <text x="75" y="66" font-size="13" text-anchor="middle">Client</text>
  <text x="132" y="66" font-size="12" style="font-family: var(--font-mono)">get user:77</text>
  <line x1="75" y1="76" x2="50" y2="144" stroke-width="1.5" stroke-dasharray="5 4" marker-end="url(#c6d-addr-bad)" style="stroke: var(--viz-bad)"/>
  <line x1="75" y1="76" x2="122" y2="144" stroke-width="1.5" stroke-dasharray="5 4" marker-end="url(#c6d-addr-bad)" style="stroke: var(--viz-bad)"/>
  <line x1="75" y1="76" x2="194" y2="144" stroke-width="1.5" stroke-dasharray="5 4" marker-end="url(#c6d-addr-bad)" style="stroke: var(--viz-bad)"/>
  <line x1="75" y1="76" x2="266" y2="144" stroke-width="1.5" stroke-dasharray="5 4" marker-end="url(#c6d-addr-bad)" style="stroke: var(--viz-bad)"/>
  <g font-size="13" font-weight="700" text-anchor="middle" class="viz-halo" style="fill: var(--viz-bad)">
    <text x="62" y="114">?</text><text x="98" y="114">?</text><text x="134" y="114">?</text><text x="170" y="114">?</text>
  </g>
  <rect x="20" y="146" width="60" height="32" rx="6" style="fill: var(--viz-node); stroke: var(--viz-node-stroke)"/>
  <rect x="92" y="146" width="60" height="32" rx="6" style="fill: var(--viz-node); stroke: var(--viz-node-stroke)"/>
  <rect x="164" y="146" width="60" height="32" rx="6" style="fill: var(--viz-node); stroke: var(--viz-node-stroke)"/>
  <rect x="236" y="146" width="60" height="32" rx="6" style="fill: var(--viz-node); stroke: var(--viz-node-stroke)"/>
  <g font-size="13" text-anchor="middle">
    <text x="50" y="167">N1</text><text x="122" y="167">N2</text><text x="194" y="167">N3</text><text x="266" y="167">N4</text>
  </g>
  <text x="160" y="200" font-size="12" text-anchor="middle" style="fill: var(--viz-bad)">every read asks all 4 nodes</text>
  <rect x="350" y="46" width="90" height="30" rx="6" style="fill: var(--viz-c6-soft); stroke: var(--viz-c6)"/>
  <text x="395" y="66" font-size="13" text-anchor="middle">Client</text>
  <text x="452" y="66" font-size="12" style="font-family: var(--font-mono)">f(user:77) = N3</text>
  <line x1="395" y1="76" x2="512" y2="143" stroke-width="2" marker-end="url(#c6d-addr-ok)" style="stroke: var(--viz-ok)"/>
  <g opacity="0.5">
    <rect x="340" y="146" width="60" height="32" rx="6" style="fill: var(--viz-node); stroke: var(--viz-node-stroke)"/>
    <rect x="412" y="146" width="60" height="32" rx="6" style="fill: var(--viz-node); stroke: var(--viz-node-stroke)"/>
    <rect x="556" y="146" width="60" height="32" rx="6" style="fill: var(--viz-node); stroke: var(--viz-node-stroke)"/>
  </g>
  <rect x="484" y="146" width="60" height="32" rx="6" stroke-width="2" style="fill: var(--viz-ok-soft); stroke: var(--viz-ok)"/>
  <g font-size="13" text-anchor="middle">
    <text x="370" y="167" opacity="0.6">N1</text><text x="442" y="167" opacity="0.6">N2</text><text x="514" y="167" font-weight="600">N3</text><text x="586" y="167" opacity="0.6">N4</text>
  </g>
  <text x="480" y="200" font-size="12" text-anchor="middle" style="fill: var(--viz-ok)">every read goes to exactly one node</text>
</svg><svg class="ch6d-n" viewBox="0 0 320 428" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Left: a client must ask all four nodes for user 77 because records were placed randomly. Right: the client computes f(user:77) = N3 and sends one request to node 3.">
  <defs>
    <marker id="c6d-addr-bad-n" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" style="fill: var(--viz-bad)"/></marker>
    <marker id="c6d-addr-ok-n" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" style="fill: var(--viz-ok)"/></marker>
  </defs>
  <rect x="8" y="8" width="304" height="204" rx="10" style="fill: var(--viz-panel); stroke: var(--viz-line)"/>
  <text x="160" y="32" font-size="13" font-weight="600" text-anchor="middle">Random placement</text>
  <rect x="30" y="46" width="90" height="30" rx="6" style="fill: var(--viz-c6-soft); stroke: var(--viz-c6)"/>
  <text x="75" y="66" font-size="13" text-anchor="middle">Client</text>
  <text x="132" y="66" font-size="12" style="font-family: var(--font-mono)">get user:77</text>
  <line x1="75" y1="76" x2="50" y2="144" stroke-width="1.5" stroke-dasharray="5 4" marker-end="url(#c6d-addr-bad-n)" style="stroke: var(--viz-bad)"/>
  <line x1="75" y1="76" x2="122" y2="144" stroke-width="1.5" stroke-dasharray="5 4" marker-end="url(#c6d-addr-bad-n)" style="stroke: var(--viz-bad)"/>
  <line x1="75" y1="76" x2="194" y2="144" stroke-width="1.5" stroke-dasharray="5 4" marker-end="url(#c6d-addr-bad-n)" style="stroke: var(--viz-bad)"/>
  <line x1="75" y1="76" x2="266" y2="144" stroke-width="1.5" stroke-dasharray="5 4" marker-end="url(#c6d-addr-bad-n)" style="stroke: var(--viz-bad)"/>
  <g font-size="13" font-weight="700" text-anchor="middle" class="viz-halo" style="fill: var(--viz-bad)">
    <text x="62" y="114">?</text><text x="98" y="114">?</text><text x="134" y="114">?</text><text x="170" y="114">?</text>
  </g>
  <rect x="20" y="146" width="60" height="32" rx="6" style="fill: var(--viz-node); stroke: var(--viz-node-stroke)"/>
  <rect x="92" y="146" width="60" height="32" rx="6" style="fill: var(--viz-node); stroke: var(--viz-node-stroke)"/>
  <rect x="164" y="146" width="60" height="32" rx="6" style="fill: var(--viz-node); stroke: var(--viz-node-stroke)"/>
  <rect x="236" y="146" width="60" height="32" rx="6" style="fill: var(--viz-node); stroke: var(--viz-node-stroke)"/>
  <g font-size="13" text-anchor="middle">
    <text x="50" y="167">N1</text><text x="122" y="167">N2</text><text x="194" y="167">N3</text><text x="266" y="167">N4</text>
  </g>
  <text x="160" y="200" font-size="12" text-anchor="middle" style="fill: var(--viz-bad)">every read asks all 4 nodes</text>
  <g transform="translate(-320,212)">
  <rect x="328" y="8" width="304" height="204" rx="10" style="fill: var(--viz-panel); stroke: var(--viz-line)"/>
  <text x="480" y="32" font-size="13" font-weight="600" text-anchor="middle">Placement = f(key)</text>
  <rect x="350" y="46" width="90" height="30" rx="6" style="fill: var(--viz-c6-soft); stroke: var(--viz-c6)"/>
  <text x="395" y="66" font-size="13" text-anchor="middle">Client</text>
  <text x="452" y="66" font-size="12" style="font-family: var(--font-mono)">f(user:77) = N3</text>
  <line x1="395" y1="76" x2="512" y2="143" stroke-width="2" marker-end="url(#c6d-addr-ok-n)" style="stroke: var(--viz-ok)"/>
  <g opacity="0.5">
    <rect x="340" y="146" width="60" height="32" rx="6" style="fill: var(--viz-node); stroke: var(--viz-node-stroke)"/>
    <rect x="412" y="146" width="60" height="32" rx="6" style="fill: var(--viz-node); stroke: var(--viz-node-stroke)"/>
    <rect x="556" y="146" width="60" height="32" rx="6" style="fill: var(--viz-node); stroke: var(--viz-node-stroke)"/>
  </g>
  <rect x="484" y="146" width="60" height="32" rx="6" stroke-width="2" style="fill: var(--viz-ok-soft); stroke: var(--viz-ok)"/>
  <g font-size="13" text-anchor="middle">
    <text x="370" y="167" opacity="0.6">N1</text><text x="442" y="167" opacity="0.6">N2</text><text x="514" y="167" font-weight="600">N3</text><text x="586" y="167" opacity="0.6">N4</text>
  </g>
  <text x="480" y="200" font-size="12" text-anchor="middle" style="fill: var(--viz-ok)">every read goes to exactly one node</text>
  </g>
</svg>`,
          caption: `Both layouts can be perfectly balanced. On the right, the client can work out where a record lives from its key. It never has to ask around.`,
        },
        {
          type: "text",
          html: `<h3>Partitions are replicated too</h3>
<p>Partitioning and replication solve different problems, so real systems combine them. The database copies each partition to several nodes (Chapter 5). Each node thus holds copies of many partitions. With single-leader replication, each partition has its own leader. The leaders are spread out, so a node can lead some partitions and follow others.</p>
<p>When a node dies, only the partitions it led need a failover, meaning a switch to a new leader. Several surviving nodes share its work instead of one taking it all.</p>
<p>You can usually choose how to replicate independently of how you partition. Leaders and followers, quorums, and replication lag all apply to each partition separately (Chapter 5). We'll mostly set replication aside here and treat a partition as one logical unit.</p>`,
        },
        {
          type: "diagram",
          title: "Partitioning combined with replication",
          svg: `<style>.dd-diagram-body svg.ch6d-n{display:none!important}@media (max-width:600px){.dd-diagram-body svg.ch6d-w{display:none!important}.dd-diagram-body svg.ch6d-n{display:block!important}}</style><svg class="ch6d-w" viewBox="0 0 640 266" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Four nodes, four partitions with three replicas each. Each node holds one leader replica and two follower replicas; dashed arrows run from each partition's leader to its two followers.">
  <defs>
    <marker id="c6d-rep-m" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" style="fill: var(--viz-c1)"/></marker>
  </defs>
  <g font-size="13" font-weight="600" text-anchor="middle">
    <text x="91.5" y="23">Node 1</text><text x="246.5" y="23">Node 2</text><text x="401.5" y="23">Node 3</text><text x="556.5" y="23">Node 4</text>
  </g>
  <rect x="24" y="32" width="135" height="226" rx="10" style="fill: var(--viz-panel); stroke: var(--viz-line)"/>
  <rect x="179" y="32" width="135" height="226" rx="10" style="fill: var(--viz-panel); stroke: var(--viz-line)"/>
  <rect x="334" y="32" width="135" height="226" rx="10" style="fill: var(--viz-panel); stroke: var(--viz-line)"/>
  <rect x="489" y="32" width="135" height="226" rx="10" style="fill: var(--viz-panel); stroke: var(--viz-line)"/>
  <g stroke-width="1.5" stroke-dasharray="5 4" fill="none" style="stroke: var(--viz-c1)">
    <path d="M111.5,50 Q169,30 226.5,50" marker-end="url(#c6d-rep-m)"/>
    <path d="M111.5,50 Q246.5,22 381.5,50" marker-end="url(#c6d-rep-m)"/>
    <path d="M266.5,104 Q324,84 381.5,104" marker-end="url(#c6d-rep-m)"/>
    <path d="M266.5,104 Q401.5,76 536.5,104" marker-end="url(#c6d-rep-m)"/>
    <path d="M421.5,158 Q479,138 536.5,158" marker-end="url(#c6d-rep-m)"/>
    <path d="M381.5,158 Q246.5,130 111.5,158" marker-end="url(#c6d-rep-m)"/>
    <path d="M536.5,212 Q401.5,184 266.5,212" marker-end="url(#c6d-rep-m)"/>
    <path d="M536.5,212 Q324,180 111.5,212" marker-end="url(#c6d-rep-m)"/>
  </g>
  <g style="fill: var(--viz-c1-soft); stroke: var(--viz-c1)">
    <rect x="32" y="50" width="119" height="32" rx="6"/>
    <rect x="187" y="104" width="119" height="32" rx="6"/>
    <rect x="342" y="158" width="119" height="32" rx="6"/>
    <rect x="497" y="212" width="119" height="32" rx="6"/>
  </g>
  <g style="fill: var(--viz-c2-soft); stroke: var(--viz-c2)">
    <rect x="187" y="50" width="119" height="32" rx="6"/>
    <rect x="342" y="50" width="119" height="32" rx="6"/>
    <rect x="342" y="104" width="119" height="32" rx="6"/>
    <rect x="497" y="104" width="119" height="32" rx="6"/>
    <rect x="497" y="158" width="119" height="32" rx="6"/>
    <rect x="32" y="158" width="119" height="32" rx="6"/>
    <rect x="32" y="212" width="119" height="32" rx="6"/>
    <rect x="187" y="212" width="119" height="32" rx="6"/>
  </g>
  <g font-size="13" text-anchor="middle">
    <text x="91.5" y="71" font-weight="600">P1 leader</text>
    <text x="246.5" y="71">P1 follower</text>
    <text x="401.5" y="71">P1 follower</text>
    <text x="246.5" y="125" font-weight="600">P2 leader</text>
    <text x="401.5" y="125">P2 follower</text>
    <text x="556.5" y="125">P2 follower</text>
    <text x="401.5" y="179" font-weight="600">P3 leader</text>
    <text x="556.5" y="179">P3 follower</text>
    <text x="91.5" y="179">P3 follower</text>
    <text x="556.5" y="233" font-weight="600">P4 leader</text>
    <text x="91.5" y="233">P4 follower</text>
    <text x="246.5" y="233">P4 follower</text>
  </g>
</svg><svg class="ch6d-n" viewBox="0 0 360 300" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Four nodes, four partitions with three replicas each. Each node holds one leader replica and two follower replicas; dashed arrows run from each partition's leader to its two followers.">
  <defs><marker id="c6d-rep-mn" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" style="fill: var(--viz-c1)"/></marker></defs>
  <g font-size="12" font-weight="600" text-anchor="middle"><text x="80" y="16">Node 1</text><text x="160" y="16">Node 2</text><text x="240" y="16">Node 3</text><text x="320" y="16">Node 4</text></g>
  <rect x="43" y="24" width="74" height="268" rx="9" style="fill: var(--viz-panel); stroke: var(--viz-line)"/>
  <rect x="123" y="24" width="74" height="268" rx="9" style="fill: var(--viz-panel); stroke: var(--viz-line)"/>
  <rect x="203" y="24" width="74" height="268" rx="9" style="fill: var(--viz-panel); stroke: var(--viz-line)"/>
  <rect x="283" y="24" width="74" height="268" rx="9" style="fill: var(--viz-panel); stroke: var(--viz-line)"/>
  <g font-size="13" font-weight="700" text-anchor="middle"><text x="20" y="77">P1</text><text x="20" y="137">P2</text><text x="20" y="197">P3</text><text x="20" y="257">P4</text></g>
  <g stroke-width="1.4" stroke-dasharray="4 3" fill="none" style="stroke: var(--viz-c1)"><path d="M88,56 Q124,40 160,56" marker-end="url(#c6d-rep-mn)"/><path d="M88,56 Q164,30 240,56" marker-end="url(#c6d-rep-mn)"/><path d="M168,116 Q204,100 240,116" marker-end="url(#c6d-rep-mn)"/><path d="M168,116 Q244,90 320,116" marker-end="url(#c6d-rep-mn)"/><path d="M248,176 Q284,160 320,176" marker-end="url(#c6d-rep-mn)"/><path d="M232,176 Q156,150 80,176" marker-end="url(#c6d-rep-mn)"/><path d="M312,236 Q196,204 80,236" marker-end="url(#c6d-rep-mn)"/><path d="M312,236 Q236,210 160,236" marker-end="url(#c6d-rep-mn)"/></g>
  <rect x="48" y="56" width="64" height="32" rx="6" style="fill: var(--viz-c1-soft); stroke: var(--viz-c1)"/><text x="80" y="76" font-size="12" font-weight="700" text-anchor="middle">leader</text>
  <rect x="128" y="56" width="64" height="32" rx="6" style="fill: var(--viz-c2-soft); stroke: var(--viz-c2)"/><text x="160" y="76" font-size="12" text-anchor="middle">follower</text>
  <rect x="208" y="56" width="64" height="32" rx="6" style="fill: var(--viz-c2-soft); stroke: var(--viz-c2)"/><text x="240" y="76" font-size="12" text-anchor="middle">follower</text>
  <rect x="128" y="116" width="64" height="32" rx="6" style="fill: var(--viz-c1-soft); stroke: var(--viz-c1)"/><text x="160" y="136" font-size="12" font-weight="700" text-anchor="middle">leader</text>
  <rect x="208" y="116" width="64" height="32" rx="6" style="fill: var(--viz-c2-soft); stroke: var(--viz-c2)"/><text x="240" y="136" font-size="12" text-anchor="middle">follower</text>
  <rect x="288" y="116" width="64" height="32" rx="6" style="fill: var(--viz-c2-soft); stroke: var(--viz-c2)"/><text x="320" y="136" font-size="12" text-anchor="middle">follower</text>
  <rect x="48" y="176" width="64" height="32" rx="6" style="fill: var(--viz-c2-soft); stroke: var(--viz-c2)"/><text x="80" y="196" font-size="12" text-anchor="middle">follower</text>
  <rect x="208" y="176" width="64" height="32" rx="6" style="fill: var(--viz-c1-soft); stroke: var(--viz-c1)"/><text x="240" y="196" font-size="12" font-weight="700" text-anchor="middle">leader</text>
  <rect x="288" y="176" width="64" height="32" rx="6" style="fill: var(--viz-c2-soft); stroke: var(--viz-c2)"/><text x="320" y="196" font-size="12" text-anchor="middle">follower</text>
  <rect x="48" y="236" width="64" height="32" rx="6" style="fill: var(--viz-c2-soft); stroke: var(--viz-c2)"/><text x="80" y="256" font-size="12" text-anchor="middle">follower</text>
  <rect x="128" y="236" width="64" height="32" rx="6" style="fill: var(--viz-c2-soft); stroke: var(--viz-c2)"/><text x="160" y="256" font-size="12" text-anchor="middle">follower</text>
  <rect x="288" y="236" width="64" height="32" rx="6" style="fill: var(--viz-c1-soft); stroke: var(--viz-c1)"/><text x="320" y="256" font-size="12" font-weight="700" text-anchor="middle">leader</text>
</svg>`,
          caption: `Each node leads some partitions and follows others. That spreads both load and the impact of a failure. The dashed arrows run from each leader to its two followers. If Node 3 dies, only P3 needs a new leader.`,
        },
        {
          type: "text",
          html: `<h3>Who does what</h3>
<p><strong>Partitioning</strong> lets you store more data and handle more writes. Each node stores and writes only its share. <strong>Replication</strong> gives you fault tolerance and more read capacity because every copy can answer reads. With replication alone, writes still hit the ceiling of one machine. With partitioning alone, you lose data whenever one disk dies.</p>
<p>If a query stays inside one partition, one node can answer it. Double the nodes and you get roughly double the throughput for those queries. The work gets harder for queries that span partitions, for transactions that must commit as one on several machines, and for <a href="#/ch6/learn/secondary-indexes">secondary indexes</a>.</p>
<h3>Three different things called partitioning</h3>
<ul>
<li><strong>Horizontal partitioning (sharding)</strong> spreads the rows of one table across machines by key. That's what this chapter covers.</li>
<li><strong>Vertical partitioning</strong> moves whole tables or groups of columns to different databases. It's often cheaper to do first because each piece stays an ordinary single-node database.</li>
<li><strong>Single-node table partitioning</strong> splits one table into pieces on <em>one</em> server. PostgreSQL's declarative partitioning and MySQL's partitioned tables do this. Queries can skip pieces they don't need (partition pruning). Dropping last month's data is instant. But it adds no capacity: the server has the same CPU, memory and disk.</li>
</ul>
<p>"We partitioned the events table by month" in Postgres is a way to handle retention and pruning. It isn't a scaling strategy. Interviewers notice when candidates blur the three.</p>
<h3>When not to partition</h3>
<p>Can one machine still handle the data and writes, with replicas for reads and fault tolerance? Don't partition yet. Scale up the machine, add read replicas, and consider moving whole tables to separate databases before you split any table's rows.</p>
<p>Sharding makes every cross-entity query, transaction and schema change harder for the life of the system. Figma scaled up and moved groups of tables into their own databases before sharding any rows. Notion kept one Postgres database until it was clearly outgrowing it.</p>`,
        },
        {
          type: "callout",
          tone: "history",
          title: "An old idea, rediscovered twice",
          html: `<p>Partitioning predates NoSQL. In the 1980s, parallel databases like Teradata and Tandem NonStop SQL spread tables across many machines. They ran queries on all partitions at once.</p>
<p>In the mid-2000s, Bigtable (2006) and Dynamo (2007) used the idea at web scale. They inspired HBase, Cassandra and Riak, which appeared alongside MongoDB and Hadoop. Most of these systems split key-value or document data and gave up joins and multi-partition transactions to do it. Distributed SQL databases like Spanner, CockroachDB, TiDB and YugabyteDB later brought SQL and transactions back. They also split and move partitions automatically.</p>`,
        },
        {
          type: "realworld",
          items: [
            {
              org: "Instagram",
              year: "2012",
              tag: "logical shards",
              html: `Instagram mapped many <strong>logical shards</strong> (Postgres schemas) onto far fewer physical database servers, as described in "Sharding &amp; IDs at Instagram". A shard can move to a new server without splitting its data again. Each 64-bit ID packs 41 bits of millisecond timestamp, 13 bits of logical shard ID and a 10-bit per-shard sequence. You can read the shard straight out of the ID.`,
            },
            {
              org: "Notion",
              year: "2021",
              tag: "480 logical shards",
              html: `Notion split one Postgres database into <strong>480 logical shards</strong> (Postgres schemas). It put them on 32 physical databases, 15 per database. Nearly every query targets one workspace, so Notion used <strong>workspace ID</strong> to keep each workspace's data together. Notion chose 480 because it has many divisors, so the shards can spread evenly across many possible host counts (see <a href="#/ch6/learn/rebalancing-strategies">rebalancing strategies</a> for the later re-shard).`,
            },
            {
              org: "Figma",
              year: "2024",
              tag: "vertical first",
              html: `Figma's databases team scaled Postgres up first, moved groups of tables to separate databases (vertical partitioning), then split rows across machines (horizontal sharding). Tables that share a shard key go into "colos" so joins and transactions within a colo stay on one shard. The team rolled out logical sharding before physical sharding to reduce risk. A query proxy, DBProxy, parses and routes queries. A query without a shard key gets scatter-gather: the proxy sends it to the shards and combines their answers.`,
            },
          ],
        },
        {
          type: "tradeoffs",
          prosLabel: "What partitioning buys",
          consLabel: "What it costs",
          pros: [
            "Storage and write throughput grow with the node count, past any single machine's ceiling.",
            "Each node holds less data. Backups, restores, index builds and maintenance like vacuum go faster.",
            "A dead node affects only the partitions it held. Leadership is spread out.",
            "For queries that stay in one partition, twice as many nodes means roughly twice the throughput.",
          ],
          cons: [
            "You have to pick a partition key. Changing it later moves almost all the data.",
            "Queries without the partition key use scatter-gather. Transactions across partitions need distributed commit (Chapter 9).",
            "Secondary indexes and uniqueness constraints get harder (see the section on secondary indexes).",
            "Skew and hot spots can leave most of the cluster idle.",
            "You have to rebalance data, route requests and keep the partition map correct.",
          ],
        },
        {
          type: "callout",
          tone: "modern",
          title: "Sharding you can buy",
          html: `<p>Since the book came out, many teams have bought partitioning rather than built it. Distributed SQL databases such as Cloud Spanner, CockroachDB, TiDB and YugabyteDB split key ranges and move them between nodes automatically. Cloud Spanner has been generally available since 2017.</p>
<p>A sharding layer lets you keep the database you know. Vitess is for MySQL, and Citus is for Postgres. YouTube created Vitess, and Slack described its migration to it in 2020. If you're choosing a partition key, look at Notion (2021) and Figma (2024). Their detailed accounts of sharding Postgres themselves are among the best free case studies.</p>`,
        },
        {
          type: "callout",
          tone: "interview",
          html: `<p>A common prompt: "Our database is running out of room. Read replicas or sharding?" The interviewer wants to see you ask which resource is running out.</p>
<p>A good answer goes like this. If the bottleneck is read load, use replicas or a cache. If it's storage or write throughput, replicas can't help, because each one holds all the data and applies every write. You need partitioning, but try scaling up and vertical partitioning first. Pick a shard key by asking which entity the busiest queries target. Then explain what gets harder: cross-shard queries, transactions, secondary indexes and rebalancing.</p>
<p>Keep sharding separate from single-node table partitioning and network partitions. Confusing them is an instant red flag.</p>`,
        },
        {
          type: "quiz",
          q: "A team wants perfectly even balance. It picks one of 10 nodes at random for each new record. What's the main drawback?",
          options: [
            "Writes get slower because generating random numbers is expensive",
            "A read for a specific key cannot know which node holds it, so it must ask all 10 nodes",
            "Random placement creates hot spots on whichever node is luckiest",
            "Every record now has to be replicated to all 10 nodes",
          ],
          answer: 1,
          explain: `Random placement balances the records, but the key doesn't tell you where a record went. So a lookup for one key has to ask all 10 nodes. Hot spots are real, but they come from uneven keys or access patterns. Randomly placed distinct records spread almost perfectly evenly. You can still choose whether and how to replicate them.`,
        },
      ],
    },
    // ------------------------------------------------------------------
    {
      id: "key-range",
      title: "Sorted key ranges: cheap scans, dangerous hot spots",
      kicker: "Strategy 1",
      concepts: ["key-range-partitioning"],
      blocks: [
        { type: "callout", tone: "insight", title: "In plain words", html: `<p>If you often read nearby records together, it helps to store them together. Keep the keys in order and set the split points where the data is, but watch out for keys that send every new write to the same machine.</p>` },
        {
          type: "problem",
          title: "Equal slices, unequal load",
          html: `<p>The simplest way to pick a partition from the key is to keep the keys in order. Partition 1 takes keys from the start of the alphabet to a cutoff. Partition 2 takes the next stretch, and so on. You could cut equal-width slices (A–E, F–J, K–O, ...), but real keys aren't evenly spaced. Far more surnames start with S or M than with Q or X. The S slice fills up while others stay nearly empty.</p>
<p>Even well-chosen boundaries can't fix keys that keep getting bigger. Think timestamps, auto-increment IDs or time-ordered UUIDs. Each new write gets the largest key so far, and that key always lives in the last range. However many partitions you have, one of them takes every insert.</p>`,
        },
        {
          type: "idea",
          html: `<p>Give each partition a <strong>contiguous range of keys</strong>, a stretch with no gaps. Put the boundaries where the data is and keep the keys <strong>sorted</strong> inside. A range scan then touches one or a few partitions. But when traffic piles into one range, especially the range for "now", you get a hot spot.</p>`,
        },
        {
          type: "analogy",
          title: "Encyclopedia volumes",
          html: `<p>A printed encyclopedia doesn't give each volume one letter. One might cover only <em>Sa–Sm</em>, another <em>U</em> through <em>Z</em>. The publisher picks those boundaries so the volumes are about equally thick.</p>
<p>To find an entry, read the spines and pull the one volume that must contain it. The entries inside are in order, so you can read neighboring entries straight through. The spine labels are the partition boundaries.</p>`,
        },
        {
          type: "text",
          html: `<h3>Boundaries follow the data</h3>
<p>Each range starts at its own minimum key and stops just before the next partition's minimum. The ranges don't need to be equally wide. Aim for the same amount of data in each, or better yet, the same load. An administrator can choose the boundaries. Or the database can split ranges that grow too big, a method called <a href="#/ch6/learn/rebalancing-strategies">dynamic partitioning</a> that we'll revisit under rebalancing.</p>
<p>To route a request, any component can binary-search the sorted list of boundaries for the key's partition. A scan from <code>k1</code> to <code>k2</code> contacts only the partitions that overlap <code>[k1, k2]</code>. That's usually one, or at most a few neighbors. Hashing gives up that property, as we'll see next.</p>`,
        },
        {
          type: "diagram",
          title: "Boundaries placed where the keys are",
          svg: `<style>.dd-diagram-body svg.ch6d-n{display:none!important}@media (max-width:600px){.dd-diagram-body svg.ch6d-w{display:none!important}.dd-diagram-body svg.ch6d-n{display:block!important}}</style><svg class="ch6d-w" viewBox="0 0 640 182" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="A bar chart of how many surnames start with each letter, above a key-space bar split into five partitions of unequal width: A–C, D–H, I–M, N–Sm and Sn–Z, each holding about a fifth of the keys.">
  <text x="20" y="13" font-size="12" style="fill: var(--viz-muted)">keys per first letter (illustrative)</text>
  <rect x="24" y="56.4" width="15" height="19.6" style="fill: var(--viz-c2-soft); stroke: var(--viz-c2)"/>
  <rect x="47.1" y="22.8" width="15" height="53.2" style="fill: var(--viz-c2-soft); stroke: var(--viz-c2)"/>
  <rect x="70.2" y="34" width="15" height="42" style="fill: var(--viz-c2-soft); stroke: var(--viz-c2)"/>
  <rect x="93.3" y="48" width="15" height="28" style="fill: var(--viz-c3-soft); stroke: var(--viz-c3)"/>
  <rect x="116.3" y="64.8" width="15" height="11.2" style="fill: var(--viz-c3-soft); stroke: var(--viz-c3)"/>
  <rect x="139.4" y="56.4" width="15" height="19.6" style="fill: var(--viz-c3-soft); stroke: var(--viz-c3)"/>
  <rect x="162.5" y="50.8" width="15" height="25.2" style="fill: var(--viz-c3-soft); stroke: var(--viz-c3)"/>
  <rect x="185.6" y="39.6" width="15" height="36.4" style="fill: var(--viz-c3-soft); stroke: var(--viz-c3)"/>
  <rect x="208.7" y="73.2" width="15" height="2.8" style="fill: var(--viz-c4-soft); stroke: var(--viz-c4)"/>
  <rect x="231.7" y="62" width="15" height="14" style="fill: var(--viz-c4-soft); stroke: var(--viz-c4)"/>
  <rect x="254.8" y="56.4" width="15" height="19.6" style="fill: var(--viz-c4-soft); stroke: var(--viz-c4)"/>
  <rect x="277.9" y="48" width="15" height="28" style="fill: var(--viz-c4-soft); stroke: var(--viz-c4)"/>
  <rect x="301" y="25.6" width="15" height="50.4" style="fill: var(--viz-c4-soft); stroke: var(--viz-c4)"/>
  <rect x="324" y="64.8" width="15" height="11.2" style="fill: var(--viz-c5-soft); stroke: var(--viz-c5)"/>
  <rect x="347.1" y="67.6" width="15" height="8.4" style="fill: var(--viz-c5-soft); stroke: var(--viz-c5)"/>
  <rect x="370.2" y="48" width="15" height="28" style="fill: var(--viz-c5-soft); stroke: var(--viz-c5)"/>
  <rect x="393.3" y="74.3" width="15" height="1.7" style="fill: var(--viz-c5-soft); stroke: var(--viz-c5)"/>
  <rect x="416.3" y="42.4" width="15" height="33.6" style="fill: var(--viz-c5-soft); stroke: var(--viz-c5)"/>
  <rect x="439.4" y="20" width="7.5" height="56" style="fill: var(--viz-c5-soft); stroke: var(--viz-c5)"/>
  <rect x="446.9" y="20" width="7.5" height="56" style="fill: var(--viz-c8-soft); stroke: var(--viz-c8)"/>
  <rect x="462.5" y="56.4" width="15" height="19.6" style="fill: var(--viz-c8-soft); stroke: var(--viz-c8)"/>
  <rect x="485.6" y="74.3" width="15" height="1.7" style="fill: var(--viz-c8-soft); stroke: var(--viz-c8)"/>
  <rect x="508.7" y="67.6" width="15" height="8.4" style="fill: var(--viz-c8-soft); stroke: var(--viz-c8)"/>
  <rect x="531.7" y="36.8" width="15" height="39.2" style="fill: var(--viz-c8-soft); stroke: var(--viz-c8)"/>
  <rect x="554.8" y="74.5" width="15" height="1.5" style="fill: var(--viz-c8-soft); stroke: var(--viz-c8)"/>
  <rect x="577.9" y="73.2" width="15" height="2.8" style="fill: var(--viz-c8-soft); stroke: var(--viz-c8)"/>
  <rect x="601" y="73.2" width="15" height="2.8" style="fill: var(--viz-c8-soft); stroke: var(--viz-c8)"/>
  <g font-size="12" text-anchor="middle" style="fill: var(--viz-muted)">
    <text x="31.5" y="92">A</text><text x="54.6" y="92">B</text><text x="77.7" y="92">C</text><text x="100.8" y="92">D</text><text x="123.8" y="92">E</text><text x="146.9" y="92">F</text><text x="170" y="92">G</text><text x="193.1" y="92">H</text><text x="216.2" y="92">I</text><text x="239.2" y="92">J</text><text x="262.3" y="92">K</text><text x="285.4" y="92">L</text><text x="308.5" y="92">M</text><text x="331.5" y="92">N</text><text x="354.6" y="92">O</text><text x="377.7" y="92">P</text><text x="400.8" y="92">Q</text><text x="423.8" y="92">R</text><text x="446.9" y="92">S</text><text x="470" y="92">T</text><text x="493.1" y="92">U</text><text x="516.2" y="92">V</text><text x="539.2" y="92">W</text><text x="562.3" y="92">X</text><text x="585.4" y="92">Y</text><text x="608.5" y="92">Z</text>
  </g>
  <rect x="20" y="100" width="69.2" height="30" style="fill: var(--viz-c2-soft); stroke: var(--viz-c2)"/>
  <rect x="89.2" y="100" width="115.4" height="30" style="fill: var(--viz-c3-soft); stroke: var(--viz-c3)"/>
  <rect x="204.6" y="100" width="115.4" height="30" style="fill: var(--viz-c4-soft); stroke: var(--viz-c4)"/>
  <rect x="320" y="100" width="126.9" height="30" style="fill: var(--viz-c5-soft); stroke: var(--viz-c5)"/>
  <rect x="446.9" y="100" width="173.1" height="30" style="fill: var(--viz-c8-soft); stroke: var(--viz-c8)"/>
  <g text-anchor="middle">
    <text x="54.6" y="120" font-size="13" font-weight="600">P1</text>
    <text x="146.9" y="120" font-size="13" font-weight="600">P2</text>
    <text x="262.3" y="120" font-size="13" font-weight="600">P3</text>
    <text x="383.5" y="120" font-size="13" font-weight="600">P4</text>
    <text x="533.5" y="120" font-size="13" font-weight="600">P5</text>
    <text x="54.6" y="148" font-size="12">A–C</text>
    <text x="146.9" y="148" font-size="12">D–H</text>
    <text x="262.3" y="148" font-size="12">I–M</text>
    <text x="383.5" y="148" font-size="12">N–Sm</text>
    <text x="533.5" y="148" font-size="12">Sn–Z</text>
  </g>
  <text x="320" y="174" font-size="12" text-anchor="middle" style="fill: var(--viz-muted)">each partition holds about a fifth of the keys, so the boundaries are uneven</text>
</svg><svg class="ch6d-n" viewBox="0 0 360 196" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="A bar chart of how many surnames start with each letter, above a key-space bar split into five partitions of unequal width: A–C, D–H, I–M, N–Sm and Sn–Z, each holding about a fifth of the keys.">
  <text x="10" y="13" font-size="11" style="fill: var(--viz-muted)">keys per first letter (illustrative)</text>
  <rect x="12.3" y="56.4" width="8.5" height="19.6" style="fill: var(--viz-c2-soft); stroke: var(--viz-c2)"/>
  <rect x="25.4" y="22.8" width="8.5" height="53.2" style="fill: var(--viz-c2-soft); stroke: var(--viz-c2)"/>
  <rect x="38.4" y="34" width="8.5" height="42" style="fill: var(--viz-c2-soft); stroke: var(--viz-c2)"/>
  <rect x="51.5" y="48" width="8.5" height="28" style="fill: var(--viz-c3-soft); stroke: var(--viz-c3)"/>
  <rect x="64.6" y="64.8" width="8.5" height="11.2" style="fill: var(--viz-c3-soft); stroke: var(--viz-c3)"/>
  <rect x="77.7" y="56.4" width="8.5" height="19.6" style="fill: var(--viz-c3-soft); stroke: var(--viz-c3)"/>
  <rect x="90.8" y="50.8" width="8.5" height="25.2" style="fill: var(--viz-c3-soft); stroke: var(--viz-c3)"/>
  <rect x="103.8" y="39.6" width="8.5" height="36.4" style="fill: var(--viz-c3-soft); stroke: var(--viz-c3)"/>
  <rect x="116.9" y="73.2" width="8.5" height="2.8" style="fill: var(--viz-c4-soft); stroke: var(--viz-c4)"/>
  <rect x="130" y="62" width="8.5" height="14" style="fill: var(--viz-c4-soft); stroke: var(--viz-c4)"/>
  <rect x="143.1" y="56.4" width="8.5" height="19.6" style="fill: var(--viz-c4-soft); stroke: var(--viz-c4)"/>
  <rect x="156.1" y="48" width="8.5" height="28" style="fill: var(--viz-c4-soft); stroke: var(--viz-c4)"/>
  <rect x="169.2" y="25.6" width="8.5" height="50.4" style="fill: var(--viz-c4-soft); stroke: var(--viz-c4)"/>
  <rect x="182.3" y="64.8" width="8.5" height="11.2" style="fill: var(--viz-c5-soft); stroke: var(--viz-c5)"/>
  <rect x="195.4" y="67.6" width="8.5" height="8.4" style="fill: var(--viz-c5-soft); stroke: var(--viz-c5)"/>
  <rect x="208.4" y="48" width="8.5" height="28" style="fill: var(--viz-c5-soft); stroke: var(--viz-c5)"/>
  <rect x="221.5" y="74.3" width="8.5" height="1.7" style="fill: var(--viz-c5-soft); stroke: var(--viz-c5)"/>
  <rect x="234.6" y="42.4" width="8.5" height="33.6" style="fill: var(--viz-c5-soft); stroke: var(--viz-c5)"/>
  <rect x="247.7" y="20" width="4.2" height="56" style="fill: var(--viz-c5-soft); stroke: var(--viz-c5)"/>
  <rect x="251.9" y="20" width="4.2" height="56" style="fill: var(--viz-c8-soft); stroke: var(--viz-c8)"/>
  <rect x="260.8" y="56.4" width="8.5" height="19.6" style="fill: var(--viz-c8-soft); stroke: var(--viz-c8)"/>
  <rect x="273.8" y="74.3" width="8.5" height="1.7" style="fill: var(--viz-c8-soft); stroke: var(--viz-c8)"/>
  <rect x="286.9" y="67.6" width="8.5" height="8.4" style="fill: var(--viz-c8-soft); stroke: var(--viz-c8)"/>
  <rect x="300" y="36.8" width="8.5" height="39.2" style="fill: var(--viz-c8-soft); stroke: var(--viz-c8)"/>
  <rect x="313.1" y="74.5" width="8.5" height="1.5" style="fill: var(--viz-c8-soft); stroke: var(--viz-c8)"/>
  <rect x="326.1" y="73.2" width="8.5" height="2.8" style="fill: var(--viz-c8-soft); stroke: var(--viz-c8)"/>
  <rect x="339.2" y="73.2" width="8.5" height="2.8" style="fill: var(--viz-c8-soft); stroke: var(--viz-c8)"/>
  <rect x="10" y="100" width="39.2" height="30" style="fill: var(--viz-c2-soft); stroke: var(--viz-c2)"/>
  <rect x="49.2" y="100" width="65.4" height="30" style="fill: var(--viz-c3-soft); stroke: var(--viz-c3)"/>
  <rect x="114.6" y="100" width="65.4" height="30" style="fill: var(--viz-c4-soft); stroke: var(--viz-c4)"/>
  <rect x="180" y="100" width="71.9" height="30" style="fill: var(--viz-c5-soft); stroke: var(--viz-c5)"/>
  <rect x="251.9" y="100" width="98.1" height="30" style="fill: var(--viz-c8-soft); stroke: var(--viz-c8)"/>
  <g font-size="11" text-anchor="middle" style="fill: var(--viz-muted)"><text x="16.5" y="92">A</text><text x="29.6" y="92">B</text><text x="42.7" y="92">C</text><text x="55.8" y="92">D</text><text x="68.8" y="92">E</text><text x="81.9" y="92">F</text><text x="95" y="92">G</text><text x="108.1" y="92">H</text><text x="121.2" y="92">I</text><text x="134.2" y="92">J</text><text x="147.3" y="92">K</text><text x="160.4" y="92">L</text><text x="173.5" y="92">M</text><text x="186.5" y="92">N</text><text x="199.6" y="92">O</text><text x="212.7" y="92">P</text><text x="225.8" y="92">Q</text><text x="238.8" y="92">R</text><text x="251.9" y="92">S</text><text x="265" y="92">T</text><text x="278.1" y="92">U</text><text x="291.2" y="92">V</text><text x="304.2" y="92">W</text><text x="317.3" y="92">X</text><text x="330.4" y="92">Y</text><text x="343.5" y="92">Z</text></g>
  <g text-anchor="middle">
    <text x="29.6" y="120" font-size="12" font-weight="600">P1</text>
    <text x="81.9" y="120" font-size="12" font-weight="600">P2</text>
    <text x="147.3" y="120" font-size="12" font-weight="600">P3</text>
    <text x="216" y="120" font-size="12" font-weight="600">P4</text>
    <text x="301" y="120" font-size="12" font-weight="600">P5</text>
    <text x="29.6" y="148" font-size="11">A–C</text>
    <text x="81.9" y="148" font-size="11">D–H</text>
    <text x="147.3" y="148" font-size="11">I–M</text>
    <text x="216" y="148" font-size="11">N–Sm</text>
    <text x="301" y="148" font-size="11">Sn–Z</text>
  </g>
  <g font-size="11" text-anchor="middle" style="fill: var(--viz-muted)"><text x="180" y="172">each partition holds about a fifth of the keys,</text><text x="180" y="188">so the boundaries are uneven</text></g>
</svg>`,
          caption: `Common letters get narrow partitions, and rarer ones get wide ones. P1 covers three letters, while P5 covers seven and a half. Cut each time you've counted another fifth of the keys, even if the cut falls in the middle of S.`,
        },
        {
          type: "text",
          html: `<h3>Sorted inside, too</h3>
<p>The database keeps keys sorted within each partition. It can use <a href="#/ch3/learn/sstables-and-lsm-trees">SSTables and LSM-trees</a> or a <a href="#/ch3/learn/b-trees">B-tree</a> (Chapter 3). So a range scan is one sequential read through neighboring keys, not a pile of random lookups. That lets you treat the key as a <strong>concatenated index</strong>, an index built from parts in a set order. Use <code>year-month-day-hour-minute-second</code> for each sensor reading, and "every reading from March 2024" is one contiguous slice.</p>
<h3>The moving hot spot</h3>
<p>That same timestamp key is a trap. Suppose you split readings into ranges by timestamp, one partition per day. Every sensor writes the current time, so today's partition takes all the writes. Older partitions get only occasional reads. At midnight the hot spot moves to a fresh partition. It only moves forward: the newest range always takes the writes, and older ranges go cold for good.</p>
<p>Any leading key part that grows over time causes this in a range-partitioned store. Think auto-increment IDs, Snowflake-style IDs, and MongoDB ObjectIds, whose first 4 bytes are a timestamp. UUIDv7 and ULIDs are time-ordered by design. That order is handy in a single-node B-tree: inserts go neatly at the right-hand edge. In a range-partitioned cluster, it aims every insert at one machine.</p>
<p>The fix is to start the key with something other than time. Prefix it with the sensor name, so the key becomes <code>(sensor, timestamp)</code>, and partition by sensor first. Writes from many sensors spread out, and "sensor 7, last 2 hours" still takes one contiguous scan. The cost lands on a different query: "all sensors, 10:00 to 11:00" now takes one scan per sensor.</p>`,
        },
        {
          type: "diagram",
          title: "Timestamp keys versus sensor-first keys",
          svg: `<style>.dd-diagram-body svg.ch6d-n{display:none!important}@media (max-width:600px){.dd-diagram-body svg.ch6d-w{display:none!important}.dd-diagram-body svg.ch6d-n{display:block!important}}</style><svg class="ch6d-w" viewBox="0 0 640 320" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Top: with key = timestamp, all eight sensors write to the Today partition while Mon, Tue and Wed sit idle. Bottom: with key = sensor then timestamp, each of four partitions receives writes from two sensors.">
  <defs>
    <marker id="c6d-ts-bad" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" style="fill: var(--viz-bad)"/></marker>
    <marker id="c6d-ts-ok" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" style="fill: var(--viz-ok)"/></marker>
  </defs>
  <text x="16" y="22" font-size="13" font-weight="600">Key = timestamp</text>
  <g stroke-width="1.5" marker-end="url(#c6d-ts-bad)" style="stroke: var(--viz-bad)">
    <line x1="110" y1="61" x2="494" y2="98"/><line x1="170" y1="61" x2="507" y2="98"/><line x1="230" y1="61" x2="520" y2="98"/><line x1="290" y1="61" x2="533" y2="98"/>
    <line x1="350" y1="61" x2="546" y2="98"/><line x1="410" y1="61" x2="559" y2="98"/><line x1="470" y1="61" x2="572" y2="98"/><line x1="530" y1="61" x2="585" y2="98"/>
  </g>
  <g style="fill: var(--viz-c6-soft); stroke: var(--viz-c6)">
    <circle cx="110" cy="48" r="13"/><circle cx="170" cy="48" r="13"/><circle cx="230" cy="48" r="13"/><circle cx="290" cy="48" r="13"/>
    <circle cx="350" cy="48" r="13"/><circle cx="410" cy="48" r="13"/><circle cx="470" cy="48" r="13"/><circle cx="530" cy="48" r="13"/>
  </g>
  <g font-size="12" text-anchor="middle">
    <text x="110" y="52">S1</text><text x="170" y="52">S2</text><text x="230" y="52">S3</text><text x="290" y="52">S4</text>
    <text x="350" y="52">S5</text><text x="410" y="52">S6</text><text x="470" y="52">S7</text><text x="530" y="52">S8</text>
  </g>
  <g style="fill: var(--viz-node); stroke: var(--viz-node-stroke)">
    <rect x="40" y="100" width="130" height="34" rx="6"/><rect x="185" y="100" width="130" height="34" rx="6"/><rect x="330" y="100" width="130" height="34" rx="6"/>
  </g>
  <rect x="475" y="100" width="130" height="34" rx="6" stroke-width="2" style="fill: var(--viz-bad-soft); stroke: var(--viz-bad)"/>
  <g font-size="13" text-anchor="middle">
    <text x="105" y="122" style="fill: var(--viz-muted)">Mon: idle</text>
    <text x="250" y="122" style="fill: var(--viz-muted)">Tue: idle</text>
    <text x="395" y="122" style="fill: var(--viz-muted)">Wed: idle</text>
    <text x="540" y="122" font-weight="600">Today: 100%</text>
  </g>
  <line x1="16" y1="156" x2="624" y2="156" style="stroke: var(--viz-line)"/>
  <text x="16" y="182" font-size="13" font-weight="600">Key = sensor, then timestamp</text>
  <g stroke-width="1.5" marker-end="url(#c6d-ts-ok)" style="stroke: var(--viz-ok)">
    <line x1="110" y1="219" x2="83" y2="254"/><line x1="170" y1="219" x2="127" y2="254"/><line x1="230" y1="219" x2="228" y2="254"/><line x1="290" y1="219" x2="272" y2="254"/>
    <line x1="350" y1="219" x2="373" y2="254"/><line x1="410" y1="219" x2="417" y2="254"/><line x1="470" y1="219" x2="518" y2="254"/><line x1="530" y1="219" x2="562" y2="254"/>
  </g>
  <g style="fill: var(--viz-c6-soft); stroke: var(--viz-c6)">
    <circle cx="110" cy="206" r="13"/><circle cx="170" cy="206" r="13"/><circle cx="230" cy="206" r="13"/><circle cx="290" cy="206" r="13"/>
    <circle cx="350" cy="206" r="13"/><circle cx="410" cy="206" r="13"/><circle cx="470" cy="206" r="13"/><circle cx="530" cy="206" r="13"/>
  </g>
  <g font-size="12" text-anchor="middle">
    <text x="110" y="210">S1</text><text x="170" y="210">S2</text><text x="230" y="210">S3</text><text x="290" y="210">S4</text>
    <text x="350" y="210">S5</text><text x="410" y="210">S6</text><text x="470" y="210">S7</text><text x="530" y="210">S8</text>
  </g>
  <g style="fill: var(--viz-ok-soft); stroke: var(--viz-ok)">
    <rect x="40" y="256" width="130" height="34" rx="6"/><rect x="185" y="256" width="130" height="34" rx="6"/><rect x="330" y="256" width="130" height="34" rx="6"/><rect x="475" y="256" width="130" height="34" rx="6"/>
  </g>
  <g font-size="13" text-anchor="middle">
    <text x="105" y="278">S1–S2: 25%</text><text x="250" y="278">S3–S4: 25%</text><text x="395" y="278">S5–S6: 25%</text><text x="540" y="278">S7–S8: 25%</text>
  </g>
  <text x="16" y="312" font-size="12" style="fill: var(--viz-muted)">cost: "all sensors, 10:00–11:00" now needs 8 range scans, one per sensor</text>
</svg><svg class="ch6d-n" viewBox="0 0 360 336" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Top: with key = timestamp, all eight sensors write to the Today partition while Mon, Tue and Wed sit idle. Bottom: with key = sensor then timestamp, each of four partitions receives writes from two sensors.">
  <defs>
    <marker id="c6d-ts-bad-n" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" style="fill: var(--viz-bad)"/></marker>
    <marker id="c6d-ts-ok-n" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" style="fill: var(--viz-ok)"/></marker>
  </defs>
  <text x="8" y="18" font-size="13" font-weight="600">Key = timestamp</text>
  <g stroke-width="1.3" marker-end="url(#c6d-ts-bad-n)" style="stroke: var(--viz-bad)"><line x1="30" y1="54" x2="281" y2="92"/><line x1="73" y1="54" x2="289" y2="92"/><line x1="116" y1="54" x2="297" y2="92"/><line x1="159" y1="54" x2="305" y2="92"/><line x1="202" y1="54" x2="313" y2="92"/><line x1="245" y1="54" x2="321" y2="92"/><line x1="288" y1="54" x2="329" y2="92"/><line x1="331" y1="54" x2="337" y2="92"/></g>
  <g style="fill: var(--viz-c6-soft); stroke: var(--viz-c6)"><circle cx="30" cy="42" r="12"/><circle cx="73" cy="42" r="12"/><circle cx="116" cy="42" r="12"/><circle cx="159" cy="42" r="12"/><circle cx="202" cy="42" r="12"/><circle cx="245" cy="42" r="12"/><circle cx="288" cy="42" r="12"/><circle cx="331" cy="42" r="12"/></g>
  <g font-size="11" text-anchor="middle"><text x="30" y="46">S1</text><text x="73" y="46">S2</text><text x="116" y="46">S3</text><text x="159" y="46">S4</text><text x="202" y="46">S5</text><text x="245" y="46">S6</text><text x="288" y="46">S7</text><text x="331" y="46">S8</text></g>
  <g style="fill: var(--viz-node); stroke: var(--viz-node-stroke)"><rect x="8" y="94" width="80" height="32" rx="6"/><rect x="95" y="94" width="80" height="32" rx="6"/><rect x="182" y="94" width="80" height="32" rx="6"/></g>
  <rect x="269" y="94" width="80" height="32" rx="6" stroke-width="2" style="fill: var(--viz-bad-soft); stroke: var(--viz-bad)"/>
  <g font-size="12" text-anchor="middle"><text x="48" y="114" style="fill: var(--viz-muted)">Mon: idle</text><text x="135" y="114" style="fill: var(--viz-muted)">Tue: idle</text><text x="222" y="114" style="fill: var(--viz-muted)">Wed: idle</text><text x="309" y="114" font-weight="600">Today: 100%</text></g>
  <line x1="8" y1="146" x2="352" y2="146" style="stroke: var(--viz-line)"/>
  <text x="8" y="170" font-size="13" font-weight="600">Key = sensor, then timestamp</text>
  <g stroke-width="1.3" marker-end="url(#c6d-ts-ok-n)" style="stroke: var(--viz-ok)"><line x1="30" y1="206" x2="34" y2="242"/><line x1="73" y1="206" x2="62" y2="242"/><line x1="116" y1="206" x2="121" y2="242"/><line x1="159" y1="206" x2="149" y2="242"/><line x1="202" y1="206" x2="208" y2="242"/><line x1="245" y1="206" x2="236" y2="242"/><line x1="288" y1="206" x2="295" y2="242"/><line x1="331" y1="206" x2="323" y2="242"/></g>
  <g style="fill: var(--viz-c6-soft); stroke: var(--viz-c6)"><circle cx="30" cy="194" r="12"/><circle cx="73" cy="194" r="12"/><circle cx="116" cy="194" r="12"/><circle cx="159" cy="194" r="12"/><circle cx="202" cy="194" r="12"/><circle cx="245" cy="194" r="12"/><circle cx="288" cy="194" r="12"/><circle cx="331" cy="194" r="12"/></g>
  <g font-size="11" text-anchor="middle"><text x="30" y="198">S1</text><text x="73" y="198">S2</text><text x="116" y="198">S3</text><text x="159" y="198">S4</text><text x="202" y="198">S5</text><text x="245" y="198">S6</text><text x="288" y="198">S7</text><text x="331" y="198">S8</text></g>
  <g style="fill: var(--viz-ok-soft); stroke: var(--viz-ok)"><rect x="8" y="244" width="80" height="32" rx="6"/><rect x="95" y="244" width="80" height="32" rx="6"/><rect x="182" y="244" width="80" height="32" rx="6"/><rect x="269" y="244" width="80" height="32" rx="6"/></g>
  <g font-size="12" text-anchor="middle"><text x="48" y="264">S1–S2: 25%</text><text x="135" y="264">S3–S4: 25%</text><text x="222" y="264">S5–S6: 25%</text><text x="309" y="264">S7–S8: 25%</text></g>
  <g font-size="11" style="fill: var(--viz-muted)"><text x="8" y="300">cost: "all sensors, 10:00–11:00" now needs</text><text x="8" y="316">8 range scans, one per sensor</text></g>
</svg>`,
          caption: `With time first, eight sensors write to one hot partition and the other three sit idle. Put the sensor first and writes spread out, but each sensor's readings stay in time order. The query "sensor 3, last 2 hours" still takes one scan. A time query across all sensors is no longer cheap.`,
        },
        {
          type: "text",
          html: `<h3>Shaping keys on purpose</h3>
<p>The Bigtable paper stores web pages under <strong>reversed hostnames</strong> like <code>com.cnn.www</code>. Pages from one domain sit next to each other, so one scan can read the whole site.</p>
<p>Spanner also partitions by key range. If you don't need to read in key order, it recommends <strong>bit-reversed sequences</strong> or random <strong>UUIDv4</strong> keys. Reverse the bits of consecutive values and they land far apart. Either way, you give up the original order to spread inserts.</p>
<p>OpenTSDB, a time-series database built on HBase, puts the metric ID before the timestamp in each row key. Different metrics then write to different regions instead of piling into the newest one. Later versions added optional salting, which puts a small prefix in front of the key to spread writes.</p>
<p>Bigtable and its open-source counterpart HBase both partition by key range, as does RethinkDB. Ranged sharding was MongoDB's only option before version 2.4. In distributed SQL, you'll see key ranges in Spanner, CockroachDB and TiKV, the store underneath TiDB.</p>`,
        },
        {
          type: "compare",
          title: "Three keys for the same sensor readings",
          items: [
            {
              title: "Timestamp first",
              tone: "bad",
              html: `<strong>Cheap:</strong> "everything between 10:00 and 11:00" takes one scan.<br><strong>Expensive:</strong> writes all hit the newest partition. There's always a hot spot.`,
            },
            {
              title: "Sensor, then timestamp",
              tone: "ok",
              html: `<strong>Cheap:</strong> "sensor 7, last 2 hours" takes one scan, and writes spread across sensors.<br><strong>Expensive:</strong> "all sensors, 10:00–11:00" needs one scan per sensor. One very busy sensor can still create a hot spot.`,
            },
            {
              title: "Bit-reversed or random (UUIDv4)",
              tone: "warn",
              html: `<strong>Cheap:</strong> inserts spread almost perfectly.<br><strong>Expensive:</strong> scans in time order, because the keys no longer follow that order. That's effectively hashing, the next section's strategy.`,
            },
          ],
        },
        {
          type: "realworld",
          items: [
            {
              org: "Google Bigtable",
              year: "2006",
              tag: "tablets",
              html: `Bigtable sorts rows by key in lexicographic (dictionary) order. It splits rows as needed into ranges called <strong>tablets</strong>, roughly 100–200 MB each by default. In the paper's Webtable example, reversed hostnames like <code>com.cnn.www</code> keep pages from one domain next to each other.`,
            },
            {
              org: "Google Cloud Spanner",
              tag: "schema docs",
              html: `Spanner splits data by key range. If the first key column keeps increasing, like a timestamp or sequence, every insert goes to one server. The schema docs suggest UUIDv4, bit-reversed sequences, putting a hash of the value first, or reordering the key columns. Indexes are tables too, so indexing a timestamp can create the same hot spot.`,
            },
            {
              org: "Apache HBase",
              tag: "hotspotting",
              html: `Regions are contiguous row-key ranges. The HBase Reference Guide warns that increasing row keys, common in time series, send all writes to one region. It calls this "hotspotting" and suggests salting, hashing or reversing the key.`,
            },
            {
              org: "MongoDB",
              tag: "ranged sharding",
              html: `Range-based sharding was the only option before version 2.4. MongoDB's docs warn about shard keys that keep increasing, such as an ObjectId or a timestamp. Every insert goes to the chunk with the largest key, so a single shard gets them all.`,
            },
          ],
        },
        {
          type: "callout",
          tone: "mistake",
          title: "When key ranges work well",
          html: `<p>It's tempting to treat key ranges as the naive choice and hashing as the fix. But when range scans matter and access is spread out, key ranges are the right choice. That's why Bigtable, HBase, Spanner and CockroachDB use them. They become dangerous only when traffic piles into one range. In that case, changing the key usually beats changing how you partition.</p>`,
        },
        {
          type: "callout",
          tone: "interview",
          html: `<p>Design prompts about metrics, IoT or logs almost always involve timestamps. Interviewers want you to spot, before they point it out, that an ever-increasing key sends all the writes to one place.</p>
<p>A good answer goes like this. Don't start the key with time. Start it with what your main queries target, such as a device, tenant or metric. Put time second, so a time range for one entity still takes one contiguous scan. Then name what's left over. Cross-entity time queries have to ask every partition. One very busy device can still create a hot spot. And an entity's data keeps growing in one place unless you add a time bucket to the key.</p>`,
        },
        {
          type: "quiz",
          q: "A metrics store splits readings by timestamp across 12 nodes, one calendar month per node. Where does the load go on an ordinary day?",
          options: [
            "Even, because every node covers the same length of time",
            "Every write goes to the current month's node, while the other 11 serve only reads of older data",
            "Range queries such as \"last 7 days\" must be scattered to all 12 nodes",
            "The database automatically splits the current month across all 12 nodes",
          ],
          answer: 1,
          explain: `Each month gets the same span of time, but new timestamps all fall in the current month. A "last 7 days" query is cheap here: it asks just one or two nodes. Even if the database splits the hot month, the newest keys all land in the newest piece.`,
        },
      ],
    },
    // ------------------------------------------------------------------
    {
      id: "hash-partitioning",
      title: "Hashing buys evenness by giving up order",
      kicker: "Strategy 2",
      concepts: ["hash-based-partitioning", "compound-partition-key", "data-colocation"],
      blocks: [
        { type: "callout", tone: "insight", title: "In plain words", html: `<p>Keys that look alike can send too much work to one machine. Turn each key into a number that spreads the work out, or do that to just the first part of the key to keep related records together.</p>` },
        {
          type: "problem",
          title: "How to spread similar keys without tuning",
          html: `<p>Key ranges need boundaries that match the data, and sequential or clustered keys can still overwhelm a range. Think sequential IDs, timestamps or ten thousand users whose names start with "Mc". We want to spread <em>any</em> pattern like that evenly without tuning. A hash function does this by turning almost identical inputs into numbers that look unrelated.</p>
<p>Don't reach for the language's built-in hash. Java's <code>Object.hashCode()</code> uses object identity unless a class overrides it. Ruby's <code>Object#hash</code> can differ between processes. Python has randomized <code>str</code> hashes in each process since version 3.3. Two app servers can disagree about where <code>"user:42"</code> belongs, so one writes it where the other never looks.</p>`,
        },
        {
          type: "idea",
          html: `<p>Put the key through a <strong>stable, well-mixing hash</strong>, then give each partition a <strong>range of hash values</strong>. This spreads similar keys evenly. It also scatters records a range query might want to read together. With a <strong>compound key</strong>, a key made of several parts, you can hash one part and keep the rest in order.</p>`,
        },
        {
          type: "text",
          html: `<h3>What the hash has to do</h3>
<p>A partitioning hash has two jobs. It must <strong>spread</strong> keys uniformly, so sequential or similar keys land far apart. And it must be <strong>stable</strong>: the same key gives the same hash for as long as the data exists. It has to match across processes, machines, languages and library versions. It doesn't need to be cryptographically strong because nobody is trying to reverse it.</p>
<p>Real systems use simple, well-known functions. Cassandra's older RandomPartitioner and MongoDB's hashed sharding use MD5. Since version 1.2, Cassandra's default has been Murmur3Partitioner. It uses MurmurHash3 to produce tokens from -2<sup>63</sup> to 2<sup>63</sup>-1. Voldemort uses Fowler-Noll-Vo, and Redis Cluster uses CRC16.</p>`,
        },
        {
          type: "code",
          lang: "python",
          title: "An unstable hash and a stable one",
          code: `# Built-in hash() of a str is seeded randomly per process (Python 3.3+):
#   $ python3 -c 'print(hash("user:42") % 8)'    ->  e.g. 3
#   $ python3 -c 'print(hash("user:42") % 8)'    ->  e.g. 6   (new process, new seed)
# Two app servers would disagree about where "user:42" lives.

import hashlib

N_PARTITIONS = 8                    # a fixed partition count, never the node count
RANGE = 2**64 // N_PARTITIONS       # each partition owns one slice of the hash space

def partition_for(key: str) -> int:
    h = int.from_bytes(hashlib.md5(key.encode("utf-8")).digest()[:8], "big")
    return h // RANGE               # same answer in every process, on every machine`,
          caption: `The outputs in the comments are examples; yours will change from run to run, which is the point. Fixing PYTHONHASHSEED makes hash() repeatable, but a named algorithm over the key's bytes, MD5 here, gives the same answer from any language.`,
        },
        {
          type: "text",
          html: `<h3>Ranges of hash values</h3>
<p>Each partition now owns a <strong>range of hash values</strong> instead of a range of keys. With a 32-bit hash and 4 partitions, P0 owns hashes 0 to 2<sup>30</sup>-1. P1 gets the next quarter, and so on. A key goes to the partition whose range contains its hash. You can space the boundaries evenly, as here, or pick them pseudo-randomly.</p>
<p>Don't use <code>hash(key) mod number_of_nodes</code>. Adding a node would reshuffle almost every key, as <a href="#/ch6/learn/rebalancing">rebalancing</a> shows. Taking the hash modulo a <em>fixed</em> partition count is fine. Redis Cluster takes CRC16 of the key mod 16,384 hash slots. That number never changes.</p>
<p>You'll sometimes hear <strong>consistent hashing</strong> for pseudo-randomly chosen boundaries. The term comes from Karger and colleagues' 1997 work on distributing web caches. The book prefers <em>hash partitioning</em> because the other name is confusing for databases. "Consistent" means most keys stay put when the set of nodes changes. It has nothing to do with replicas agreeing or the C in ACID.</p>`,
        },
        {
          type: "diagram",
          title: "Neighboring keys, scattered hashes",
          svg: `<style>.dd-diagram-body svg.ch6d-n{display:none!important}@media (max-width:600px){.dd-diagram-body svg.ch6d-w{display:none!important}.dd-diagram-body svg.ch6d-n{display:block!important}}</style><svg class="ch6d-w" viewBox="0 0 640 156" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Three consecutive readings from sensor S1 hash to positions in partitions P2, P0 and P3 of a hash space split into four equal ranges.">
  <defs>
    <marker id="c6d-hash-m" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" style="fill: var(--viz-c6)"/></marker>
  </defs>
  <g style="fill: var(--viz-c6-soft); stroke: var(--viz-c6)">
    <rect x="40" y="8" width="150" height="28" rx="6"/><rect x="245" y="8" width="150" height="28" rx="6"/><rect x="450" y="8" width="150" height="28" rx="6"/>
  </g>
  <g font-size="12" text-anchor="middle" style="font-family: var(--font-mono)">
    <text x="115" y="27">S1 @ 10:00:01</text><text x="320" y="27">S1 @ 10:00:02</text><text x="525" y="27">S1 @ 10:00:03</text>
  </g>
  <g font-size="12" text-anchor="middle" style="fill: var(--viz-muted)">
    <text x="115" y="54">hash = 0xA3…</text><text x="320" y="54">hash = 0x1C…</text><text x="525" y="54">hash = 0xE7…</text>
  </g>
  <g stroke-width="1.5" marker-end="url(#c6d-hash-m)" style="stroke: var(--viz-c6)">
    <line x1="115" y1="60" x2="402" y2="98"/><line x1="320" y1="60" x2="86" y2="98"/><line x1="525" y1="60" x2="561" y2="98"/>
  </g>
  <g style="fill: var(--viz-c3-soft); stroke: var(--viz-c3)">
    <rect x="20" y="100" width="150" height="28"/><rect x="170" y="100" width="150" height="28"/><rect x="320" y="100" width="150" height="28"/><rect x="470" y="100" width="150" height="28"/>
  </g>
  <g font-size="13" font-weight="600" text-anchor="middle">
    <text x="95" y="119">P0</text><text x="245" y="119">P1</text><text x="395" y="119">P2</text><text x="545" y="119">P3</text>
  </g>
  <g font-size="12" style="fill: var(--viz-muted)">
    <text x="20" y="146">0</text><text x="170" y="146" text-anchor="middle">2³⁰</text><text x="320" y="146" text-anchor="middle">2³¹</text><text x="470" y="146" text-anchor="middle">3 × 2³⁰</text><text x="620" y="146" text-anchor="end">2³²</text>
  </g>
</svg><svg class="ch6d-n" viewBox="0 0 360 156" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Three consecutive readings from sensor S1 hash to positions in partitions P2, P0 and P3 of a hash space split into four equal ranges.">
  <defs><marker id="c6d-hash-mn" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" style="fill: var(--viz-c6)"/></marker></defs>
  <g style="fill: var(--viz-c6-soft); stroke: var(--viz-c6)"><rect x="8" y="8" width="108" height="28" rx="6"/><rect x="126" y="8" width="108" height="28" rx="6"/><rect x="244" y="8" width="108" height="28" rx="6"/></g>
  <g font-size="11" text-anchor="middle" style="font-family: var(--font-mono)"><text x="62" y="26">S1 @ 10:00:01</text><text x="180" y="26">S1 @ 10:00:02</text><text x="298" y="26">S1 @ 10:00:03</text></g>
  <g font-size="11" text-anchor="middle" style="fill: var(--viz-muted)"><text x="62" y="53">hash = 0xA3…</text><text x="180" y="53">hash = 0x1C…</text><text x="298" y="53">hash = 0xE7…</text></g>
  <g stroke-width="1.5" marker-end="url(#c6d-hash-mn)" style="stroke: var(--viz-c6)"><line x1="62" y1="60" x2="226.5" y2="98"/><line x1="180" y1="60" x2="47.2" y2="98"/><line x1="298" y1="60" x2="316.8" y2="98"/></g>
  <g style="fill: var(--viz-c3-soft); stroke: var(--viz-c3)"><rect x="10" y="100" width="85" height="28"/><rect x="95" y="100" width="85" height="28"/><rect x="180" y="100" width="85" height="28"/><rect x="265" y="100" width="85" height="28"/></g>
  <g font-size="12" font-weight="600" text-anchor="middle"><text x="52.5" y="119">P0</text><text x="137.5" y="119">P1</text><text x="222.5" y="119">P2</text><text x="307.5" y="119">P3</text></g>
  <g font-size="11" style="fill: var(--viz-muted)"><text x="10" y="146">0</text><text x="95" y="146" text-anchor="middle">2³⁰</text><text x="180" y="146" text-anchor="middle">2³¹</text><text x="265" y="146" text-anchor="middle">3 × 2³⁰</text><text x="350" y="146" text-anchor="end">2³²</text></g>
</svg>`,
          caption: `Three readings one second apart land in three different partitions. The hash values are made up. That spreads the writes, but "S1 from 10:00:01 to 10:00:03" can no longer go to one place.`,
        },
        {
          type: "text",
          html: `<h3>The price: order is gone</h3>
<p>A good hash scatters neighboring keys on purpose. You can no longer send a range query on the key to one partition. MongoDB's hashed sharding sends it to every shard. Riak, Couchbase and Voldemort don't support range queries on the primary key at all. You traded a write hot spot for a <strong>scatter-gather</strong> read.</p>
<p>Compare three layouts below. Eight sensors each write one reading a minute, keyed by (sensor, time), into four partitions. Pick how keys map to partitions and drag the clock. Then run two queries: one sensor for the last 2 hours, and all sensors for one hour.</p>`,
        },
        {
          type: "viz",
          id: "ch6/range-vs-hash",
          title: "Range versus hash partitioning",
          caption: `Start with <em>Time range</em>, the four 6-hour ranges from the opening story. At 14:xx today, every write lands in P2 on node C, the overloaded third node. Drag the Clock and watch the hot spot move. Switch to <em>Hash of key</em>. The bars even out, but <em>Query: S3, last 2 h</em> asks all four partitions. Pick <em>Sensor, then time</em> and run both queries. The per-sensor query takes one scan, while the all-sensors query needs eight. Now turn on <em>S3 is 10x busier</em>. A key prefix only spreads load evenly if its values get even traffic.`,
        },
        {
          type: "text",
          html: `<p>Under <em>Time range</em>, one partition takes 100% of writes. Moving the clock moves the hot spot. <em>Hash of key</em> spreads those writes, but now S3's rows are mixed with other sensors' rows in every partition. Even a two-hour query for one sensor needs a four-way scatter-gather.</p>
<p><em>Sensor, then time</em> spreads writes across sensors and keeps S3's readings together in order in one partition. But a busy sensor can still make its partition hot. A time query across all sensors needs one scan per sensor.</p>
<h3>Compound keys: hash the entity, sort within it</h3>
<p>Several databases build in that third layout. Cassandra hashes only the first part of its <strong>compound primary key</strong> to choose a partition. That's the <strong>partition key</strong>. The other columns, called <strong>clustering columns</strong>, sort the rows inside that partition's SSTables.</p>
<p>With <code>PRIMARY KEY ((user_id), posted_at)</code>, all of user 42's posts sit together in time order. "User 42's posts in March" takes one contiguous scan in one partition. Different users still spread evenly across the cluster.</p>`,
        },
        {
          type: "diagram",
          title: "Anatomy of a compound key",
          svg: `<style>.dd-diagram-body svg.ch6d-n{display:none!important}@media (max-width:600px){.dd-diagram-body svg.ch6d-w{display:none!important}.dd-diagram-body svg.ch6d-n{display:block!important}}</style><svg class="ch6d-w" viewBox="0 0 640 262" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="The key user_id = 42, posted_at = 2024-03-09 is split: the partition key goes through hash() to partition 7 of 16; inside partition 7, user 42's rows are contiguous and sorted by posted_at, so March is one contiguous scan.">
  <defs>
    <marker id="c6d-ckey-m" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" style="fill: var(--viz-muted)"/></marker>
    <marker id="c6d-ckey-c2" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" style="fill: var(--viz-c2)"/></marker>
  </defs>
  <rect x="20" y="14" width="158" height="34" rx="6" style="fill: var(--viz-c3-soft); stroke: var(--viz-c3)"/>
  <rect x="182" y="14" width="248" height="34" rx="6" style="fill: var(--viz-c2-soft); stroke: var(--viz-c2)"/>
  <text x="99" y="36" font-size="13" text-anchor="middle" style="font-family: var(--font-mono)">user_id = 42</text>
  <text x="306" y="36" font-size="12" text-anchor="middle" style="font-family: var(--font-mono)">posted_at = 2024-03-09 10:00</text>
  <text x="99" y="66" font-size="12" font-weight="600" text-anchor="middle">partition key</text>
  <text x="306" y="66" font-size="12" font-weight="600" text-anchor="middle">clustering column</text>
  <line x1="99" y1="72" x2="99" y2="98" stroke-width="1.5" marker-end="url(#c6d-ckey-m)" style="stroke: var(--viz-muted)"/>
  <rect x="44" y="100" width="110" height="30" rx="6" style="fill: var(--viz-node); stroke: var(--viz-node-stroke)"/>
  <text x="99" y="120" font-size="13" text-anchor="middle" style="font-family: var(--font-mono)">hash()</text>
  <line x1="99" y1="130" x2="99" y2="158" stroke-width="1.5" marker-end="url(#c6d-ckey-m)" style="stroke: var(--viz-muted)"/>
  <rect x="20" y="160" width="158" height="34" rx="6" style="fill: var(--viz-c3-soft); stroke: var(--viz-c3)"/>
  <text x="99" y="182" font-size="13" text-anchor="middle">partition 7 of 16</text>
  <line x1="178" y1="177" x2="218" y2="177" stroke-width="1.5" marker-end="url(#c6d-ckey-m)" style="stroke: var(--viz-muted)"/>
  <rect x="220" y="86" width="404" height="168" rx="10" style="fill: var(--viz-panel); stroke: var(--viz-line)"/>
  <text x="236" y="106" font-size="12" font-weight="600">inside partition 7</text>
  <rect x="232" y="151" width="160" height="72" rx="4" style="fill: var(--viz-c2-soft); stroke: var(--viz-c2)"/>
  <g font-size="12" style="font-family: var(--font-mono)">
    <text x="240" y="128" style="fill: var(--viz-muted)">user 1187 · Jan 03</text>
    <text x="240" y="146">user 42 · Feb 27</text>
    <text x="240" y="164">user 42 · Mar 01</text>
    <text x="240" y="182">user 42 · Mar 03</text>
    <text x="240" y="200">user 42 · Mar 09</text>
    <text x="240" y="218">user 42 · Mar 28</text>
    <text x="240" y="236">user 42 · Apr 02</text>
  </g>
  <path d="M398,153 h8 v68 h-8" stroke-width="1.5" fill="none" style="stroke: var(--viz-c2)"/>
  <line x1="370" y1="70" x2="450" y2="156" stroke-width="1.5" marker-end="url(#c6d-ckey-c2)" style="stroke: var(--viz-c2)"/>
  <text x="416" y="172" font-size="12" font-weight="600">sorted by posted_at</text>
  <text x="416" y="190" font-size="12">one contiguous scan:</text>
  <text x="416" y="206" font-size="12">user 42, March</text>
</svg><svg class="ch6d-n" viewBox="0 0 360 366" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="The key user_id = 42, posted_at = 2024-03-09 is split: the partition key goes through hash() to partition 7 of 16; inside partition 7, user 42's rows are contiguous and sorted by posted_at, so March is one contiguous scan.">
  <defs>
    <marker id="c6d-ckey-mn" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" style="fill: var(--viz-muted)"/></marker>
    <marker id="c6d-ckey-c2n" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" style="fill: var(--viz-c2)"/></marker>
  </defs>
  <rect x="8" y="10" width="118" height="32" rx="6" style="fill: var(--viz-c3-soft); stroke: var(--viz-c3)"/>
  <rect x="132" y="10" width="220" height="32" rx="6" style="fill: var(--viz-c2-soft); stroke: var(--viz-c2)"/>
  <text x="67" y="31" font-size="12" text-anchor="middle" style="font-family: var(--font-mono)">user_id = 42</text>
  <text x="242" y="31" font-size="11" text-anchor="middle" style="font-family: var(--font-mono)">posted_at = 2024-03-09 10:00</text>
  <text x="67" y="60" font-size="12" font-weight="600" text-anchor="middle">partition key</text>
  <text x="242" y="60" font-size="12" font-weight="600" text-anchor="middle">clustering column</text>
  <line x1="67" y1="66" x2="67" y2="86" stroke-width="1.5" marker-end="url(#c6d-ckey-mn)" style="stroke: var(--viz-muted)"/>
  <rect x="22" y="88" width="90" height="28" rx="6" style="fill: var(--viz-node); stroke: var(--viz-node-stroke)"/>
  <text x="67" y="107" font-size="12" text-anchor="middle" style="font-family: var(--font-mono)">hash()</text>
  <line x1="67" y1="116" x2="67" y2="136" stroke-width="1.5" marker-end="url(#c6d-ckey-mn)" style="stroke: var(--viz-muted)"/>
  <rect x="8" y="138" width="118" height="30" rx="6" style="fill: var(--viz-c3-soft); stroke: var(--viz-c3)"/>
  <text x="67" y="158" font-size="12" text-anchor="middle">partition 7 of 16</text>
  <line x1="67" y1="168" x2="67" y2="192" stroke-width="1.5" marker-end="url(#c6d-ckey-mn)" style="stroke: var(--viz-muted)"/>
  <rect x="8" y="194" width="344" height="164" rx="10" style="fill: var(--viz-panel); stroke: var(--viz-line)"/>
  <text x="20" y="214" font-size="12" font-weight="600">inside partition 7</text>
  <rect x="14" y="259" width="152" height="72" rx="4" style="fill: var(--viz-c2-soft); stroke: var(--viz-c2)"/>
  <g font-size="12" style="font-family: var(--font-mono)">
    <text x="22" y="236" style="fill: var(--viz-muted)">user 1187 · Jan 03</text>
    <text x="22" y="254">user 42 · Feb 27</text>
    <text x="22" y="272">user 42 · Mar 01</text>
    <text x="22" y="290">user 42 · Mar 03</text>
    <text x="22" y="308">user 42 · Mar 09</text>
    <text x="22" y="326">user 42 · Mar 28</text>
    <text x="22" y="344">user 42 · Apr 02</text>
  </g>
  <path d="M172,261 h8 v68 h-8" stroke-width="1.5" fill="none" style="stroke: var(--viz-c2)"/>
  <line x1="262" y1="66" x2="262" y2="262" stroke-width="1.5" marker-end="url(#c6d-ckey-c2n)" style="stroke: var(--viz-c2)"/>
  <text x="188" y="282" font-size="12" font-weight="600">sorted by posted_at</text>
  <text x="188" y="300" font-size="12">one contiguous scan:</text>
  <text x="188" y="316" font-size="12">user 42, March</text>
</svg>`,
          caption: `The hash of the partition key picks the partition. The clustering column orders the rows inside it. User 42's March posts sit together, even though partition 7 holds many other users too.`,
        },
        {
          type: "text",
          html: `<p>DynamoDB has a <strong>partition key</strong> and an optional <strong>sort key</strong>. In Bigtable or HBase, a row key like <code>user42#reversed_timestamp</code> keeps one user's rows together, newest first. Redis Cluster's <strong>hash tags</strong> hash only the part between braces. That puts <code>{user42}.cart</code> and <code>{user42}.profile</code> in the same slot.</p>
<p>Pick the partition key based on what your most important queries target. Pick the sort key based on the order those queries read in.</p>
<h3>Co-location: keep together what you use together</h3>
<p>The same idea works across tables. Start each tenant table's key with <code>tenant_id</code> so a tenant's orders, invoices and users share a partition. Joins and transactions within that tenant can then stay on one machine.</p>
<p>Spanner's <strong>interleaved tables</strong> store child rows inside the parent row's key range. Citus <strong>co-locates</strong> tables that it distributes by the same column. Figma groups tables that share a shard key into "colos".</p>
<p>Data you can't keep together costs you later, in scatter-gather reads, global indexes or cross-partition transactions. See Chapter 7 for transactions and Chapter 9 for two-phase commit.</p>
<h3>How to keep a partition from growing forever</h3>
<p>A busy chat channel can pile years of messages into one partition. Eventually it's too big to read, compact or repair comfortably. The usual fix is a <strong>time bucket</strong>, a fixed time window in the partition key. Discord used <code>(channel_id, bucket)</code> with a fixed 10-day window. Recent messages take one or two buckets to read, and old buckets stop growing.</p>
<p>Hashing can't spread a single key. Identical keys produce identical hashes, so every request for one celebrity's counter still lands on one partition. The next section takes that on.</p>`,
        },
        {
          type: "table",
          title: "Three ways to map keys to partitions",
          headers: ["", "Key range", "Hash of the whole key", "Compound key (hash entity, sort within)"],
          rows: [
            ["Sequential or time-ordered keys", "All writes hit the newest range", "Writes spread evenly", "Writes spread if the entities are about equally busy"],
            ["Range scan over the key", "One or a few partitions", "Every partition (scatter-gather)", "One entity: ask one partition. Across entities: ask every partition"],
            ["Choosing boundaries", "Follow the data: set boundaries by hand or split automatically", "Even hash ranges, no tuning", "Even ranges of partition-key hashes"],
            ["One very hot key", "One partition", "One partition", "One partition"],
            ["Examples", "Bigtable, HBase, Spanner, CockroachDB, MongoDB ranged sharding", "MongoDB hashed sharding, Redis Cluster, Riak, Voldemort", "Cassandra, ScyllaDB, DynamoDB (partition key + sort key)"],
          ],
          note: "Notice the hot-key row. None of these layouts can split a single key, which is what we'll tackle next.",
        },
        {
          type: "realworld",
          items: [
            {
              org: "Apache Cassandra",
              tag: "Murmur3 + clustering",
              html: `Murmur3Partitioner has been the default since Cassandra 1.2. The earlier RandomPartitioner used MD5. With CQL's <code>PRIMARY KEY ((partition key), clustering columns...)</code>, Cassandra hashes only the partition key. The clustering columns set the row order within the partition.`,
            },
            {
              org: "Amazon DynamoDB",
              tag: "partition + sort key",
              html: `DynamoDB hashes the partition key's value to pick a storage partition. With a composite primary key, items with the same partition key stay together in sort-key order. A Query needs an exact partition key and can also specify a range on the sort key.`,
            },
            {
              org: "Discord",
              year: "2017",
              tag: "time buckets",
              html: `In "How Discord Stores Billions of Messages", Discord used <code>(channel_id, bucket)</code> in Cassandra, with a fixed 10-day bucket. It sorted messages by a time-ordered Snowflake <code>message_id</code>. Reading a channel's recent messages scans one partition in order. No partition grows forever.`,
            },
            {
              org: "Redis Cluster",
              tag: "hash slots + tags",
              html: `Redis Cluster divides the keyspace into 16,384 <strong>hash slots</strong>: slot = CRC16(key) mod 16384. With a hash tag, it hashes only the non-empty text between the first <code>{</code> and the next <code>}</code>. So <code>{user42}.cart</code> and <code>{user42}.profile</code> share a slot, and multi-key operations on them work.`,
            },
          ],
        },
        {
          type: "callout",
          tone: "mistake",
          title: "\"We hash the key, so we can't have hot spots\"",
          html: `<p>Hashing spreads <em>distinct</em> keys evenly. It can't help when one key gets a huge share of the traffic. With a compound key, the same goes for one entity that's far bigger or busier than the rest.</p>
<p>"Consistent hashing" tells you where to put records. It can't promise that replicas agree or that transactions preserve the rules your data should obey. On its own, it can't even promise even load, as <a href="#/ch6/learn/rebalancing">rebalancing</a> shows.</p>`,
        },
        {
          type: "callout",
          tone: "interview",
          html: `<p>Almost every design interview asks you to pick a partition key. Interviewers want to hear how you got there.</p>
<p>A good answer goes like this: list the top two or three queries. Use the entity they target, such as a user, tenant, channel or device, as the partition key. Use the order they read in as the sort key.</p>
<p>Then check three things out loud. First, <strong>cardinality and balance</strong>: are there many distinct values, with no single one dominating? Second, <strong>growth</strong>: add a time bucket if one entity's partition would grow forever. Third, <strong>what becomes scatter-gather</strong>: any query missing the partition key. Mention that you'd hash the partition key unless you need range scans across entities.</p>`,
        },
        {
          type: "quiz",
          q: "A Cassandra table has PRIMARY KEY ((user_id), posted_at). Which query can read one stretch of rows in one partition?",
          options: [
            "All posts made in March by any user",
            "Users whose user_id is between 1000 and 2000",
            "Posts by user 42 between March 1 and March 31",
            "The 10 newest posts across all users",
          ],
          answer: 2,
          explain: `Only user_id is hashed, so user 42's rows share one partition. They're sorted by posted_at, so a date range for that user takes one scan. A date range for all users has to visit every partition because that sort order is local to each user. A range of user IDs is scattered by the hash. The 10 newest posts across all users also span partitions.`,
        },
      ],
    },
    // ------------------------------------------------------------------
    {
      id: "hot-spots",
      title: "When one key is hotter than a whole partition",
      kicker: "Skew",
      concepts: ["hot-spot", "key-salting"],
      blocks: [
        { type: "callout", tone: "insight", title: "In plain words", html: `<p>When everyone likes the same post, one machine can drown in writes while the others have room to spare. Split the count across several keys, or collect likes in the app and send fewer updates.</p>` },
        {
          type: "problem",
          title: "One busy key can overload a partition",
          html: `<p>Even a perfect hash sends every request for the same key to the same partition. Think of a celebrity's new post, a viral video's view counter, a flash-sale product or one enormous tenant. A single key can get tens of thousands of requests per second. One partition takes them all, while the cluster-wide average looks fine.</p>
<p>Adding nodes does nothing because one key never spans two partitions. Most databases of the book's era couldn't compensate automatically. The overloaded partition throttled or slowed requests for every other key that shared it. Hashing spreads uneven <em>keys</em>. Here it's the <em>access pattern</em> that's uneven, and the partitioner can't see it.</p>`,
        },
        {
          type: "idea",
          html: `<p>A partitioner can only spread <strong>distinct keys</strong>. The app has to turn one hot key into many keys, or many writes into fewer. Either way, there's a cost when you read.</p>`,
        },
        {
          type: "text",
          html: `<h3>Where hot keys come from</h3>
<ul>
<li><strong>Celebrities.</strong> The book uses a social-media account with millions of followers. When it does something, writes pour in for one key, like the user's ID or the ID of the post everyone's reacting to.</li>
<li><strong>Counters.</strong> Likes, views, the stock level of a flash-sale item: every increment writes the same key.</li>
<li><strong>Time as the whole partition key.</strong> Partition by date and today's partition stays hot even with hashing. "Today" is still one value.</li>
<li><strong>Giant tenants.</strong> In a multi-tenant system keyed by tenant ID, one customer can be bigger than the next thousand combined.</li>
</ul>
<h3>Salting: split one key into many</h3>
<p>The book adds a small random number to the hot key. With a two-digit suffix (00 to 99), writes for <code>post:42</code> go to <code>post:42#00</code> through <code>post:42#99</code>. That's up to 100 distinct keys that can hash to different partitions. This is <strong>salting</strong>, also called <strong>write sharding</strong>.</p>
<p>The bill arrives on reads. To count post 42's likes, read all 100 sub-keys and add them up. That's 100 requests, a merge, and a wait for the slowest partition (tail latency amplification, Chapter 1).</p>
<p>Salt only the few keys that are actually hot. Keep a registry of which keys are split and how many ways. Plan how to switch between a split and unsplit key without losing writes in flight.</p>
<p>A <strong>random</strong> suffix spreads writes as widely as possible, but every read asks all k sub-keys. You can also use a <strong>calculated</strong> suffix. Append <code>hash(order_id) mod k</code> to a hot date key, for example. Writes still spread over k sub-keys, but a read for a specific order knows exactly which sub-key to ask for.</p>
<p>The sandbox below has 8 partitions. Each can handle 1,000 writes per second, DynamoDB's documented write limit per partition. Ordinary traffic fills each to 50%. Then a viral post's like counter, <code>post:42</code>, starts taking 2,500 writes per second.</p>`,
        },
        {
          type: "viz",
          id: "ch6/hot-key-split",
          title: "Splitting a hot key",
          caption: `Start with all 2,500 writes/s for post:42 using one key. P3 runs at 300% of its limit, while the other seven sit at 50%. Raise <em>Split into k sub-keys</em> to 5, then 8. Press <em>Read like count</em> each time, then try 9 and 16. At 8 sub-keys, writes already spread as far as they can. At 9, P3 holds two sub-keys and is over its limit again. At 16 the bars look like 8, but each read still pays k requests. Set k back to 1, raise the hot key to 6,000/s, and turn on <em>Combine writes in app</em>. The hot bar drops without more read requests, but the count lags and you can lose increments.`,
        },
        {
          type: "text",
          html: `<p>At k = 1, all 2,500 writes/s hit one key on P3. It throttles 2,000 writes/s while seven partitions sit at half load. More partitions wouldn't help. Split five ways and five partitions each take exactly 1,000/s, right at the limit. Split eight ways and they're all comfortably below it.</p>
<p>There are only 8 partitions, so 16 sub-keys give the same bars as 8. In between, partitions with two sub-keys get twice the share. At k = 9, P3 goes over its limit again. Meanwhile, each read needs more requests as k grows. Turn on <em>Salt every key</em> and every ordinary read pays k requests too. That's why you salt only the keys that need it.</p>
<p><strong>Write combining</strong> leaves the key alone. Each app server buffers increments and sends one "+n" write every 100 ms. No matter how viral <code>post:42</code> gets, 20 servers send at most 200 writes/s. Reads still take one request.</p>
<p>The count can lag by up to one flush interval. If a server crashes, the increments it was holding are lost. That's fine for likes and unacceptable for payments.</p>
<h3>Read-hot and write-hot keys need different tools</h3>
<p>A <strong>read-hot</strong> key gets lots of reads. A cache, CDN or read replica can help because many copies can answer the same read. <strong>Request coalescing</strong> also helps: turn identical reads that arrive together into one database query.</p>
<p>A <strong>write-hot</strong> key gets lots of writes. Split it, combine writes, or use a data structure built for concurrent updates. Examples include sharded counters and the CRDT counters in Chapter 5. Apps can also handle the extremes separately. Twitter's hybrid fan-out treats celebrity accounts differently from everyone else (Chapter 1).</p>
<h3>Skew in size, not just in traffic</h3>
<p>A key can be a problem because it's enormous rather than busy. One chat channel's entire history can create a "wide" partition that's slow to read, compact and repair. The fix is the time bucket from the previous section: put a fixed time window into the partition key.</p>
<h3>How to find hot keys</h3>
<p>Average CPU and throughput per node can hide one hot key. Sample by key and track the busiest ones with top-N metrics. CloudWatch Contributor Insights reports DynamoDB's most-accessed and most-throttled keys.</p>
<p>Key Visualizer draws heatmaps of reads and writes across Bigtable and Spanner key ranges over time. Hot rows stand out, as do keys that keep increasing. <code>redis-cli --hotkeys</code> lists Redis's hottest keys if the server uses an LFU eviction policy.</p>`,
        },
        {
          type: "compare",
          title: "What each hot-key fix costs",
          items: [
            {
              title: "Split the key",
              tone: "warn",
              html: `With salting, or write sharding, k sub-keys spread writes over up to k partitions.<br><strong>Cost:</strong> each read asks k sub-keys and waits for the slowest. The app has to track which keys are split.`,
            },
            {
              title: "Combine writes",
              tone: "ok",
              html: `App servers batch increments and send "+n" at fixed intervals. That caps the rate of database writes.<br><strong>Cost:</strong> counts lag by a flush interval. A server crash loses the increments it was holding.`,
            },
            {
              title: "Absorb reads",
              tone: "info",
              html: `Caches, CDNs, read replicas and request coalescing serve the same hot value many times.<br><strong>Cost:</strong> reads can be stale. None of this helps if writes make the key hot.`,
            },
          ],
        },
        {
          type: "realworld",
          items: [
            {
              org: "Amazon DynamoDB",
              tag: "per-partition limits",
              html: `Each partition serves at most <strong>3,000 read capacity units and 1,000 write capacity units</strong> per second, regardless of the table's total capacity. AWS documents write sharding for hot keys: add a random or calculated suffix to the partition key. Adaptive capacity and split-for-heat can give a busy item its own partition. One key still can't go past that partition's limits.`,
            },
            {
              org: "Discord",
              year: "2023",
              tag: "request coalescing",
              html: `Hot partitions for busy channels in Cassandra raised latency across the whole cluster, not just for those channels, as Discord describes in "How Discord Stores Trillions of Messages". Discord added Rust data services and routed requests by channel ID. The services turn simultaneous requests for the same row into one database query. In 2022 Discord moved from 177 Cassandra nodes to 72 ScyllaDB nodes. For historical messages, p99 latency fell from 40–125 ms to about 15 ms.`,
            },
            {
              org: "Facebook memcache",
              year: "2013",
              tag: "leases",
              html: `"Scaling Memcache at Facebook" (NSDI 2013) introduced <strong>leases</strong>. When a popular key is missing from the cache, only one client can refill it from the database. Other clients wait briefly or accept slightly stale data. That stops a thundering herd of identical database reads for one hot key.`,
            },
          ],
        },
        {
          type: "callout",
          tone: "modern",
          title: "Databases that split hot ranges for you",
          html: `<p>Since the book came out, several databases have learned to detect and respond to hot ranges. DynamoDB's adaptive capacity and split-for-heat move or split busy partitions. A hot item can end up on a partition of its own. CockroachDB splits ranges by load as well as by size (512 MiB by default in current versions). The two halves of a busy range can then live on different nodes. In Bigtable and Spanner, Key Visualizer shows hot ranges at a glance.</p>
<p>At best, these tools can isolate a hot key. None can make one key take more writes than one partition can serve. Beyond that limit, the app still has to split the key or combine writes.</p>`,
        },
        {
          type: "tradeoffs",
          title: "Salting a hot key",
          pros: [
            "Up to k partitions share the writes. One partition no longer caps the write rate.",
            "Works on any partitioned store, with no special database support.",
            "A calculated suffix lets you look up one item with one request.",
          ],
          cons: [
            "To read the whole key, ask all k sub-keys and wait for the slowest.",
            "Reads must merge partial results: add them, take their union, or keep the latest.",
            "You need a registry of split keys and a safe way to split and unsplit them.",
            "More sub-keys than partitions don't help. For a read-hot key, a cache is simpler.",
          ],
        },
        {
          type: "callout",
          tone: "interview",
          html: `<p>The celebrity problem comes up in nearly every social-feed, counter or ticketing design. Interviewers want you to know that consistent hashing, more nodes or a different partitioner do nothing for one hot key.</p>
<p>A good answer goes like this: ask whether reads or writes are the problem. For reads, use a cache, read replicas or request coalescing. For writes, split the key into k sub-keys, but explain the extra read requests and bookkeeping. Or combine writes in memory and explain the lag and what a crash can lose. You can also move work off the hot path, as hybrid fan-out does.</p>
<p>For extra credit, say how you'd find the hot key in the first place: per-key top-N metrics. Even managed split-for-heat can't take one key past one partition's limit.</p>`,
        },
        {
          type: "quiz",
          q: "A viral post's like counter gets 50,000 writes/s in a table split by hash across 200 nodes. Which statement is true?",
          options: [
            "Hash partitioning already spreads those writes across the 200 nodes",
            "Adding another 200 nodes would halve the load on the hot partition",
            "Switching to key-range partitioning would spread the writes",
            "All writes hit one partition. Split the key into sub-keys or combine writes before they get there",
          ],
          answer: 3,
          explain: `One key maps to one partition, whether you use a hash or a key range. More nodes lower the average load per node, but one partition still gets all the writes for the hot key. Split the key and pay for extra reads, or batch increments in memory before writing.`,
        },
      ],
    },
    // ------------------------------------------------------------------
    {
      id: "secondary-indexes",
      title: "Secondary indexes: pay on writes or pay on reads",
      kicker: "Indexes",
      concepts: ["partitioning-secondary-indexes-local-by-document", "partitioning-secondary-indexes-global-by-term", "scatter-gather"],
      blocks: [
        { type: "callout", tone: "insight", title: "In plain words", html: `<p>If you split car listings by ID, red cars could be on any machine. Keep a color list on each machine and check them all, or group the lists by color and do more work when a listing changes.</p>` },
        {
          type: "problem",
          title: "Red cars live on every partition",
          html: `<p>Partition by primary key and "get car #893" takes one hop. But apps also ask for "all red cars", "every order by customer 17" and "documents containing <em>kafka</em>". The value <em>red</em> appears on every partition. A secondary index finds all records with a given value, rather than one record by key. Partitioning scattered those records on purpose.</p>
<p>Scanning every record on every partition for each query won't work at scale. But keeping one big index on one machine sends all index reads and writes there. That brings back the very bottleneck you split the data to avoid.</p>`,
        },
        {
          type: "idea",
          html: `<p>Partition the index <strong>with the documents</strong> and you get a local index. Each write stays on one partition, but a query must ask all of them. Partition it <strong>by the indexed value</strong> and you get a global index. A query asks one place, but a write may update several index partitions, and the index usually catches up asynchronously, after the data write. You choose which side pays.</p>`,
        },
        {
          type: "text",
          html: `<p>Relational and document databases rely on secondary indexes. They're also why search servers such as Solr and Elasticsearch exist. Many key-value stores, including HBase and Voldemort, have avoided them because they don't fit neatly into partitions.</p>
<h3>Local indexes: partition the index with the documents</h3>
<p>In a <strong>document-partitioned</strong> or <strong>local index</strong>, each partition indexes only its own documents. Take a used-car site split by listing ID. Partition 0 holds cars #0–499 and knows that, among <em>its</em> cars, #112 and #388 are red. To add, update or remove a car, go to the one partition that holds it. The car and its index entries change together.</p>
<p>Reading is the problem. "Find red cars" asks every partition and merges the results because red cars could be anywhere. That's a <strong>scatter-gather</strong> read. More partitions mean more work, and the query is only as fast as the slowest partition. That's tail latency amplification (Chapter 1). Even in parallel, a query across 100 partitions waits for the slowest of 100.</p>
<p>MongoDB, Riak, Cassandra, Elasticsearch, SolrCloud and VoltDB all keep their secondary indexes per partition. Vendors recommend laying out data so common index queries can stay on one partition. When a query includes the partition key, you don't have to ask around. If listings were split by <code>dealer_id</code>, "red cars at dealer 17" would use one partition's local index. That's not always possible, especially if one query filters on several indexed fields.</p>`,
        },
        {
          type: "text",
          html: `<h3>Global indexes: partition the index by the term</h3>
<p>A <strong>global index</strong> covers all the data, but it has partitions of its own. Those partitions are based on the indexed value, so every entry for <em>red</em> goes in one index partition. This is also called a <strong>term-partitioned</strong> index. In full-text search, terms are the words in an inverted index. Here, a term is just a field value.</p>
<p>You can split by the values themselves: colors a–r in one index partition, s–z in another. That keeps range queries like "price between 1,000 and 2,000" possible. Or you can hash the values to spread the load more evenly.</p>
<p>"Find red cars" now asks just one index partition. Fetching the cars may still touch several data partitions. But the index can store the fields the query needs, as DynamoDB's index projections can.</p>
<p>Writes become the problem. One write may update several index partitions because each value can live on a different one. Repaint car #388 from red to silver and you touch the car's partition plus two index partitions. Remove 388 from <em>red</em> and add it to <em>silver</em>.</p>
<p>Making those changes commit as one takes a cross-partition (distributed) transaction. Many systems update the index <strong>asynchronously</strong> instead: they acknowledge the write when the record is stored. The index catches up later. A read right after a write may miss it. DynamoDB's global secondary indexes work this way. Oracle lets you choose local or global partitioning for each index.</p>
<h3>Uniqueness needs a global view</h3>
<p>Suppose you split users by user ID. Two sign-ups with the same email land on different partitions. Each checks its own index, finds no conflict, and accepts. A local index can't enforce uniqueness on a column outside the partition key.</p>
<p>To enforce it, use a global index that updates in the same transaction, or keep a separate record keyed by the email itself. Write that record with a conditional "insert if absent" in the same transaction as the user record.</p>
<p>If the unique key includes the partition key, each partition can check it alone. MongoDB, for instance, enforces a unique index across a sharded collection only when the index starts with the shard key.</p>
<p>The visualization below has nine cars on three data partitions. Switch between a local and a global index, slow a partition down, or add and repaint cars. You can also race a query against an asynchronous index update.</p>`,
        },
        {
          type: "viz",
          id: "ch6/secondary-index",
          title: "Local versus global secondary indexes",
          caption: `Try <em>Find red cars</em> in Local mode. Turn on <em>P2 is slow</em> and try again. The whole query waits for P2. Switch to Global and the same query asks one index partition. With Async updates, press <em>Add, then find at once</em>. The new car is missing. Drag <em>Index lag</em> to 0.9 s or less and press the same button again. Now the race goes the other way. Press <em>Repaint a car</em>. The first repaint, #388 from red to silver, touches three partitions. The lag slider uses slowed-down animation time. The latency stats are simulated milliseconds.`,
        },
        {
          type: "text",
          html: `<p>In Local mode, the query always asks all three partitions. With P2 slowed down, it takes 110 ms instead of 20. A scatter-gather is only as fast as its slowest member. In Global mode, one request to Index A answers it. P2 no longer slows this query down.</p>
<p>The bill moves to writes. A synchronous global index commits the car and its index entries in one distributed transaction, so index reads are never stale. In exchange, every indexed write takes extra round trips and holds locks on every participant until it commits.</p>
<p>An asynchronous index acknowledges the write once the data is stored. Whether "add, then find" sees the new car depends on whether the index update beats the query. Your code can't control that race. In production the lag tends to grow just when the system is busiest.</p>
<p>A third option takes index maintenance off the write path entirely. Have a separate process build the global index as <strong>derived data</strong> from the base table's change stream (Chapters 11 and 12). Writes stay fast and touch one partition. The index still lags, but you can measure that lag directly instead of having it hidden inside the database.</p>`,
        },
        {
          type: "table",
          title: "Local versus global secondary indexes",
          headers: ["", "Local index (by document)", "Global index (by term)"],
          rows: [
            ["Adding or updating a document", "One partition updates the document and its index entries together", "Update the data partition and each index partition that holds one of the values"],
            ["Repainting car #388 from red to silver", "1 partition", "3 partitions: update the car, remove it from red, add it to silver"],
            ["Query by indexed value", "Ask every partition (scatter-gather) unless the query gives the partition key", "Ask one index partition. Fetch documents too unless the index has the fields you need"],
            ["Latency is set by", "The slowest partition", "For reads, the index partition. For synchronous writes, the slowest participant"],
            ["Freshness of index reads", "The index and data change together", "Often asynchronous, so a read just after a write can miss it. Fresh only with a distributed transaction"],
            ["Unique constraint on a non-partition-key column", "The index can't enforce it alone", "Possible if the index and data update in the same transaction"],
            ["Examples", "MongoDB, Cassandra, Elasticsearch, SolrCloud, Riak, VoltDB, DynamoDB local secondary indexes (LSIs)", "DynamoDB global secondary indexes (GSIs), Riak's search feature, Spanner, CockroachDB, TiDB, YugabyteDB"],
          ],
        },
        {
          type: "realworld",
          items: [
            {
              org: "Elasticsearch",
              tag: "document-partitioned",
              html: `Each shard is a self-contained Lucene index with an inverted index over its own documents. A search asks one copy of every shard. A coordinating node merges the top hits (query-then-fetch). Every search is a scatter-gather, so more shards mean more work per query.`,
            },
            {
              org: "MongoDB",
              tag: "broadcast queries",
              html: `Each shard keeps its own secondary indexes. Without the shard key, the <code>mongos</code> router asks all shards and merges the results. With the shard key, it asks the shard that owns that key.`,
            },
            {
              org: "Amazon DynamoDB",
              tag: "GSI vs LSI",
              html: `<p><strong>Global secondary indexes</strong> (GSIs) update asynchronously and support only eventually consistent reads. AWS says changes usually arrive in a fraction of a second, but there's no upper bound to rely on. A GSI with too little capacity throttles writes to the base table.</p><p><strong>Local secondary indexes</strong> (LSIs) share the table's partition key and support strongly consistent reads. You have to create them with the table. They limit the items for each partition-key value to 10 GB.</p>`,
            },
            {
              org: "Google Spanner / CockroachDB",
              tag: "transactional index",
              html: `These databases store secondary indexes in separate key ranges. They update the index in the same transaction as the base table, so index reads agree with the data. Every indexed write has to commit across ranges, often across nodes too.`,
            },
          ],
        },
        {
          type: "callout",
          tone: "modern",
          title: "Distributed SQL chose the transactional global index",
          html: `<p>Spanner, CockroachDB, YugabyteDB and TiDB store each secondary index as another table. It has its own key range, split by the indexed columns. The database updates the index and the row in the same distributed transaction. Index reads stay as fresh as the data, but each indexed write needs a cross-partition commit.</p>
<p>Cassandra went the other way and kept indexes local. Its native secondary indexes and Storage-Attached Indexing (SAI), added in Cassandra 5.0, are both per node. Its server-maintained global alternative, materialized views, was later marked experimental.</p>`,
        },
        {
          type: "callout",
          tone: "interview",
          html: `<p>Interviewers ask how you'd list a customer's orders if the table is sharded by order ID. They want you to explain what each index costs.</p>
<p>A good answer goes like this: a local index keeps writes cheap, but every query asks every shard and waits for the slowest. A global index split by customer gives one-hop reads, but every order write also updates another partition. You can use two-phase commit for slower writes, or update asynchronously and allow stale reads.</p>
<p>If reads dominate and a little staleness is fine, use an async global index or build a view from change data capture. If reads must be fresh, use a transactional index. Often the best move is to change the key so the busiest query includes the partition key. For bonus points, explain why a unique email needs a global view.</p>`,
        },
        {
          type: "quiz",
          q: "A product catalog has 64 partitions split by product ID. Color searches are the busiest query and writes are rare. Which index fits, and what does it cost?",
          options: [
            "A local index, because each color query then hits a single partition",
            "A global index split by color. A query asks one index partition, but product writes may update a remote index partition, often asynchronously",
            "A local index, because each product write must update all 64 partitions",
            "A global index, even though color queries still have to ask all 64 partitions",
          ],
          answer: 1,
          explain: `Writes are rare, so it's worth doing extra work on them to make reads ask just one index partition. With a local index, any partition might hold products of a given color, so each color query is a 64-way scatter-gather. A local index write touches only one partition. It's the global index whose writes reach other partitions. And asking all 64 partitions describes a local index, not a global one.`,
        },
      ],
    },
  ],
});
