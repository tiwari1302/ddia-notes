// Chapter 5: Replication
// Authoring guide: docs/AUTHORING.md
DDIA.registerChapter({
  id: "ch5",
  part: 2,
  number: 5,
  title: "Replication",
  tagline: "Copies keep data alive and close to users. The real subject is every way those copies can disagree, and what to do about it.",
  overview: `<p><strong>Replication</strong> means keeping live copies of the same data on several machines. Copies near users cut <strong>latency</strong>, while copies on separate hardware keep the system <strong>available</strong> if a node or datacenter dies. More copies also let the system serve more <strong>reads</strong>.</p>
<p>Static data is easy to copy. Changes are what make replication hard: every replica must apply every write. That's why replication never scales writes or replaces a backup (<a href="#/ch5/learn/why-replicate">why replicate</a>).</p>
<p>When should the database <strong>tell the client "OK"</strong>? Waiting for other replicas makes a write durable and keeps copies in agreement. If you wait for them all, one slow or unreachable node stalls every write. Not waiting is fast and keeps writes available, but the copies disagree for a while. Followers lag, acknowledged writes can vanish in a failover, and two places can accept conflicting writes. Each design picks when to say "OK" and has to handle the disagreement it allows.</p>
<p>In <strong>single-leader</strong> replication, one node orders all writes. That leaves you to choose synchronous or asynchronous replication, decide how to <a href="#/ch5/learn/node-outages">fail over</a>, and pick a log format. You also need to handle <a href="#/ch5/learn/replication-lag">problems caused by lag</a>: read-your-writes, monotonic reads and consistent prefix are ways to avoid them. <strong>Multi-leader</strong> replication lets several nodes accept writes across regions or offline, so <a href="#/ch5/learn/write-conflicts">writes can conflict</a>. <strong>Leaderless</strong> replication uses <a href="#/ch5/learn/leaderless-quorums">quorums</a> instead of a leader: a write waits for w confirmations and a read waits for r replies, out of n replicas. When w + r &gt; n, the two groups overlap. The chapter also covers the <a href="#/ch5/learn/quorum-limits">limits</a> of that rule.</p>
<p>The chapter ends with the general tool behind conflict handling: <a href="#/ch5/learn/concurrent-writes">tracking which writes depend on which</a>. It uses version vectors, siblings and CRDTs instead of trusting clocks. <a href="#/ch6/learn/why-partition">Chapter 6</a> picks up partitioning. <a href="#/ch8/learn/ordering-by-timestamps">Chapter 8</a> covers unreliable clocks, and <a href="#/ch9/learn/consensus">Chapter 9</a> covers consensus.</p>`,

  // ------------------------------------------------------------------
  // CONCEPTS (teaching order, grouped by deep-dive section)
  // ------------------------------------------------------------------
  concepts: [
    // --- why-replicate ---
    {
      id: "why-replicate",
      term: "Why replicate?",
      def: `Replication keeps live copies of the same data on several machines and applies every change to each copy. Copies close to users cut latency, separate machines keep the service up through outages, and more machines can serve more reads.`,
      problem: `With one machine, a disk failure takes down the service and every request from another continent has to cross the ocean and back. That machine also limits how many reads you can serve. Restoring a nightly backup takes hours and loses up to a day of writes.`,
      why: `The extra copies can keep the system up if a node or a whole datacenter fails. Copying static data is easy; spreading <em>changes</em> is the hard part. Single-leader, multi-leader and leaderless replication are three ways to do it. <strong>Replication doesn't scale writes</strong>, because every copy gets every write. It doesn't replace a backup either: a bad <code>DELETE</code> reaches every copy within milliseconds. Here, each node holds the whole dataset. If it doesn't fit, split it into partitions and replicate each part, as in Chapter 6.`,
      ex: `MediaWiki, the software behind Wikipedia, sends most reads to MySQL/MariaDB replicas of each primary. That is classic read scaling. Amazon Aurora keeps six copies of every page across three Availability Zones (AZs). Its write quorum is 4 of 6 and its read quorum is 3 of 6, so it keeps writing after losing a whole AZ. In January 2017, GitLab lost about six hours of data after a primary's data directory was deleted by mistake. Its replicas couldn't help, and several backup mechanisms turned out not to work.`,
      section: "why-replicate",
    },

    // --- leaders-and-followers ---
    {
      id: "single-leader-replication",
      term: "Single-leader replication",
      def: `One copy of the database, the <strong>leader</strong> (primary, master), accepts all writes and adds them to a replication log. The <strong>followers</strong> (replicas, secondaries, standbys) apply the changes in the order listed in the log.`,
      problem: `Clients may read from any replica but write only to the leader. If copies accepted writes on their own, they could apply updates in different orders and silently end up with different data. One node defines the order.`,
      why: `The leader puts all writes in one order, so replicas don't have to resolve write conflicts. A follower's log matches the start of the leader's log, but may be missing the most recent writes. That's easier to reason about. But all writes go to one node in one region, followers lag, and a leader's death means you have to switch leaders safely.`,
      ex: `PostgreSQL streaming replication, MySQL binlog replication, Oracle Data Guard, SQL Server Always On availability groups and MongoDB replica sets all work this way. So does every Kafka partition: one leader broker, and followers fetch from it. Raft-based systems such as etcd, and each range in CockroachDB, are also single-leader. The difference is that a majority vote elects the leader.`,
      section: "leaders-and-followers",
    },
    {
      id: "synchronous-vs-asynchronous-replication",
      term: "Synchronous vs asynchronous replication",
      def: `<strong>Synchronous</strong>: the leader reports success only after a follower confirms it has the write. <strong>Asynchronous</strong>: the leader reports success as soon as the write is durable locally, and followers catch up in the background.`,
      problem: `The leader must decide when to say OK. Waiting for followers costs latency and availability. Not waiting risks losing writes the client was told were saved.`,
      why: `With <strong>fully synchronous</strong> replication, one slow follower slows every write, and one dead follower stops them all. <strong>Asynchronous</strong> replication is very common, especially with many or remote followers. It is fast and the leader never blocks, but acknowledged writes can be lost on failover. <strong>Semi-synchronous</strong> replication is the usual middle ground. Products differ in the details. PostgreSQL blocks commits when no synchronous standby is available. MySQL semi-sync silently falls back to async after a timeout. Also, in PostgreSQL, <code>synchronous_commit = on</code> means the standby has <em>flushed</em> the write-ahead log (WAL) to disk. It does not mean a read there will see the write. Only <code>remote_apply</code> guarantees that.`,
      ex: `In PostgreSQL you combine <code>synchronous_standby_names</code> with <code>synchronous_commit</code>. In MySQL you use the semi-sync plugin. Amazon RDS Multi-AZ (classic) replicates synchronously to a standby in another AZ. Kafka's producer <code>acks</code> setting is the same dial. <code>acks=1</code> is effectively asynchronous replication, and <code>acks=all</code> waits for the in-sync replicas.`,
      section: "leaders-and-followers",
    },
    {
      id: "semi-synchronous-replication",
      term: "Semi-synchronous replication",
      def: `The leader waits for one follower to confirm each write, and the other followers catch up in the background. If that follower fails or slows down, another takes over so every acknowledged write is on at least two nodes.`,
      problem: `Fully synchronous replication lets one slow or dead follower stall every write, but fully asynchronous replication can lose writes that the client was told were saved. The book's semi-sync guarantees two durable copies without relying on one particular follower.`,
      why: `Always say which semi-sync you mean. MySQL's "semi-sync" waits for a reply from any replica, but stops waiting after a timeout of 10 s by default. That limits how long the leader waits, but it can then say "OK" to writes that exist only on the leader.`,
      ex: `In PostgreSQL, <code>synchronous_standby_names = 'FIRST 1 (s1, s2)'</code> is the book's semi-sync: if s1 disappears, s2 becomes synchronous. PostgreSQL 10+ also supports quorum commit: <code>'ANY 1 (s1, s2)'</code> waits for whichever standby replies first. MySQL's lossless semi-sync waits for one replica to confirm the write. If <code>rpl_semi_sync_master_timeout</code> expires, MySQL switches back to async. MySQL renamed that setting <code>rpl_semi_sync_source_timeout</code> in 8.0.26. The lossless wait point is <code>AFTER_SYNC</code>, the default since 5.7.`,
      section: "leaders-and-followers",
    },

    // --- node-outages ---
    {
      id: "new-follower-setup",
      term: "Setting up a new follower",
      def: `Take a snapshot, a copy of the leader's data as of one point in time, without locking it. Restore it on the new follower, then stream every change since that point until the follower catches up.`,
      problem: `If you copy live data files, different files can reflect different points in time. Locking the database for the hours a copy takes means downtime.`,
      why: `Record the exact log position that matches the snapshot: a PostgreSQL LSN (log sequence number), MySQL binlog coordinates or a GTID set (global transaction IDs). That position tells you where to start streaming changes. The leader must still have its log from that position onward. If it has already discarded that part, the new follower can't catch up from that copy and needs a fresh snapshot. To avoid slowing the leader down, copy from an existing replica or limit how fast you copy. Add the new replica to the read pool only once its lag is near zero.`,
      ex: `Tools for this: pg_basebackup (PostgreSQL), Percona XtraBackup, the CLONE plugin in MySQL 8.0.17+, and MongoDB initial sync. GitLab's January 2017 incident started here. A lagging replica needed WAL the primary had already removed. Engineers had to re-seed it with pg_basebackup, and during that work the primary's data was deleted by mistake.`,
      section: "node-outages",
    },
    {
      id: "catch-up-recovery",
      term: "Catch-up recovery",
      def: `After a crash or lost connection, a follower picks up where it left off. It asks the leader for every change after the last one it applied.`,
      problem: `Followers restart often: they crash, reboot or get upgrades. Copying the whole dataset again each time would be slow and expensive.`,
      why: `Restarting is cheap only if the leader still has the part of the log the follower needs. A PostgreSQL replication slot keeps WAL until the replica uses it. If the replica disappears, that log can fill the primary's disk. If the log no longer goes far enough back, the follower needs a full re-sync. That can happen with a small <code>wal_keep_size</code> or a small oplog window.`,
      ex: `PostgreSQL standbys resume streaming from their last replayed LSN. The <code>wal_keep_size</code> setting helps keep the WAL they need. MySQL replicas resume from their binlog coordinates or GTID set. A MongoDB secondary that falls behind the primary's oplog window is stale and needs a fresh initial sync.`,
      section: "node-outages",
    },
    {
      id: "failover",
      term: "Failover",
      def: `Failover replaces a failed leader, either by hand or automatically. <strong>Detect</strong> the failure, <strong>choose</strong> a new leader, then <strong>reconfigure</strong> clients to send writes to it.`,
      problem: `A dead leader means no writes. Failure detection almost always uses a heartbeat timeout: if the leader stops checking in, you can't tell whether it crashed, paused or became unreachable. The book's example is 30 s.`,
      why: `An election or a controller node picks the new leader, ideally the most up-to-date replica. Getting every node to agree is a consensus problem (Chapter 9). Redirect clients quickly without losing data, and make the old leader a follower if it comes back. These risks explain why some teams prefer manual failover.<ul>
<li><strong>Lost writes</strong>: with async replication the new leader may lack the old leader's last acknowledged writes, which are usually discarded.</li><li><strong>Disagreeing systems</strong>: anything outside the database that saw those writes no longer matches. In GitHub's 2012 incident, an out-of-date MySQL follower was promoted and reissued auto-increment keys. Those keys were also used in Redis, so some private data was shown to the wrong users.</li><li><strong>Split brain</strong>: the old leader keeps accepting writes.</li><li><strong>Timeout tuning</strong>: too long means a long outage. Too short means needless failovers during load spikes, which make an overloaded system worse.</li></ul>`,
      ex: `Patroni elects a PostgreSQL primary through etcd, Consul, ZooKeeper or Kubernetes. It can refuse to promote a replica that lags more than <code>maximum_lag_on_failover</code>. MongoDB replica sets call an election after <code>electionTimeoutMillis</code> (10 s by default) and roll back unreplicated writes on the old primary. Kafka elects a new partition leader from the in-sync replicas. In October 2018, a 43-second loss of connectivity at GitHub led Orchestrator to promote West Coast primaries. Reconciling the writes on both sides cost 24 hours 11 minutes of degraded service.`,
      section: "node-outages",
    },
    {
      id: "split-brain",
      term: "Split brain",
      def: `In split brain, two nodes each think they're the leader and both take writes. The two histories drift apart, and single-leader replication has no rule for merging them.`,
      problem: `Failure detection relies on timeouts, which can't tell a dead leader from a paused or unreachable one. So a follower may be promoted while the old leader is still alive and serving clients.`,
      why: `Majority election ensures at most one leader per term, because two majorities always overlap. Raft, Paxos or a coordination service can run the election. An old leader can still act until it learns it was replaced, so election alone isn't enough. Use fencing to stop it from writing, for example with <strong>fencing tokens</strong> that storage checks. A <strong>lease</strong> also tells a leader when it must stop serving. Chapter 8 covers leases and fencing tokens. STONITH ("shoot the other node in the head") is a cruder safeguard. If it is poorly designed, it can shut down both nodes.`,
      ex: `Before 7.0, Elasticsearch needed <code>discovery.zen.minimum_master_nodes</code> set to a majority of master-eligible nodes, or a partition could elect two masters. 7.0 (2019) manages that quorum automatically. In GitHub's October 2018 incident, both coasts ended up holding writes the other lacked. ZooKeeper, etcd and Consul exist largely to provide split-brain-safe leader election.`,
      section: "node-outages",
    },

    // --- replication-logs ---
    {
      id: "replication-log-types",
      term: "Replication log types",
      def: `A replication log tells followers what changed on the leader. You can send the original SQL, changes to disk pages, or changes to rows, or capture changes at the application level.`,
      problem: `Followers must replay exactly what the leader did. The format determines whether replay gives the same result, whether versions must match, and whether other systems can read the log.`,
      why: `<strong>Statement-based</strong> replication asks followers to re-run each INSERT, UPDATE or DELETE. The book uses NOW() and RAND() to show how the same function can give different results when replayed. MySQL handles NOW() by logging the statement's timestamp.<br><br><code>UUID()</code>, <code>SYSDATE()</code> and <code>UPDATE … LIMIT</code> without ORDER BY are still unsafe.<br><br>Statements that depend on existing data or auto-increment must run in the same order everywhere. Triggers and user-defined functions (UDFs) can also have side effects.<br><br>With <strong>write-ahead log (WAL) shipping</strong>, the leader sends the storage engine's log of which bytes changed on each page. Replay is exact, but followers need the same storage format and major version.<br><br>A <strong>logical (row-based)</strong> log ships row changes instead. It doesn't tie followers to the same format, version or engine. It also works as a CDC feed: Chapter 11 covers change data capture.<br><br>With <strong>trigger-based</strong> replication, triggers or an external tool capture changes at the application level and apply them elsewhere. This is the most flexible option, but also the most prone to overhead and bugs.`,
      ex: `VoltDB uses statement-based replication safely by allowing only deterministic transactions. MySQL offers <code>binlog_format</code> STATEMENT, MIXED or ROW, and ROW has been the default since 5.7.7. PostgreSQL streaming replication and Oracle redo shipping are physical. PostgreSQL logical replication and the MongoDB oplog are logical. Bucardo, Databus and Slony-I use triggers, and Oracle GoldenGate reads the database log.`,
      section: "replication-logs",
    },
    {
      id: "logical-replication",
      term: "Logical (row-based) replication log",
      def: `A logical replication log records which rows changed and how. It doesn't depend on how the database stores those rows on disk.`,
      problem: `Replaying SQL statements can give different results. Sending the physical WAL ties followers to the exact storage format and version. That blocks zero-downtime upgrades and keeps other systems from reading the log.`,
      why: `For an insert, the log records all column values. For a delete, it records the row's key; for an update, the key and new values. A commit record follows.<br><br>Since the log describes rows rather than bytes, a follower can run a different major version or storage engine. That allows near-zero-downtime upgrades and migrations. Warehouses, caches, search indexes and audit trails can read the log too. That's change data capture.<br><br>A bulk UPDATE produces a separate record for each row. Tables need a primary key or a full copy of each old row, as with PostgreSQL's <code>REPLICA IDENTITY FULL</code>. PostgreSQL's built-in logical replication doesn't copy DDL statements, so you apply schema changes separately.`,
      ex: `Examples include the MySQL ROW binlog, PostgreSQL logical decoding and replication, and MongoDB's oplog. PostgreSQL added logical decoding in 9.4 and built-in publish/subscribe logical replication in 10. Teams use it for major-version upgrades. MongoDB records an <code>$inc</code> as the resulting <code>$set</code>. That makes the oplog entry idempotent: applying it twice is harmless. Debezium streams MySQL binlog and PostgreSQL logical decoding into Kafka.`,
      section: "replication-logs",
    },

    // --- replication-lag ---
    {
      id: "replication-lag",
      term: "Replication lag",
      def: `Replication lag is how long a follower takes to apply a write after the leader applies it. It's usually a fraction of a second.`,
      problem: `Read scaling requires asynchronous followers, so a read can hit a replica that hasn't applied a recent write yet. Lag can grow to seconds or minutes near capacity, during follower recovery or when the network has trouble.`,
      why: `Measure lag by subtracting the follower's last applied log position from the leader's. Users notice lag when a follower is behind what they've already done or seen. Their write is missing, data goes backwards, or an effect appears before its cause. What happens if lag reaches minutes? Pretending async replication is synchronous is how these bugs ship.`,
      ex: `PostgreSQL's <code>pg_stat_replication</code> shows the sent, write, flush and replay LSNs (log positions). Since version 10 it also shows <code>write_lag</code>, <code>flush_lag</code> and <code>replay_lag</code>. MySQL's <code>Seconds_Behind_Source</code> can mislead. It shows 0 while the receiver thread is behind, and NULL when replication has stopped. So teams measure with a heartbeat table (pt-heartbeat). Load balancers drop replicas beyond a lag bound from the read pool.`,
      section: "replication-lag",
    },
    {
      id: "eventual-consistency",
      term: "Eventual consistency",
      def: `If writes stop, all replicas eventually agree on the value. Eventual consistency promises no deadline and says nothing about what readers see in the meantime.`,
      problem: `To scale reads and keep the system up, apps need followers that can catch up in the background. The warning for anyone using them: the copies may disagree for a while.`,
      why: `Apps may need a stronger promise about what each user sees: read-your-writes, monotonic reads or consistent prefix. The book credits Douglas Terry et al. with the term "eventual consistency" and Werner Vogels with making it widely known.`,
      ex: `Amazon DynamoDB reads are eventually consistent unless you request a strongly consistent read, which costs twice the read capacity. Amazon S3 became strongly read-after-write consistent in December 2020. Azure Cosmos DB offers "Eventual" as the weakest of its five consistency levels.`,
      section: "replication-lag",
    },
    {
      id: "read-your-writes-consistency",
      term: "Read-your-writes consistency",
      def: `With read-your-writes consistency, your later reads show what you wrote or something newer. Also called read-after-write consistency, it makes no promise about other users' writes.`,
      problem: `Users who submit data and can't see it on reload assume it was lost, then resubmit or complain.`,
      why: `Every fix is about routing reads. <ul><li>Read data the user can edit, such as their own profile, from the leader.</li><li>For a window after the user's last write, read from the leader. Make the window longer than the p99 lag (the 99th-percentile lag).</li><li>Have the client remember the <strong>log position</strong> (LSN or GTID) of its last write. Send reads only to replicas that have replayed past it. If none has, wait or fall back to the leader. Prefer this to wall-clock timestamps, which depend on clock sync.</li><li><strong>Across devices</strong>, a position remembered on the phone doesn't help the laptop. So store the last-write position centrally per user. If you need leader reads, route all of a user's devices to the same region.</li></ul>`,
      ex: `Rails 6 sends a session's reads to the primary for a configurable delay after it writes. Its example uses 2 s. MongoDB causally consistent sessions (3.6) and Cosmos DB Session consistency pass a token with each request. MediaWiki's ChronologyProtector waits for a replica that has caught up to the user's write position. PostgreSQL <code>synchronous_commit = remote_apply</code> makes reads on a synchronous standby include the write, at the cost of write latency. Facebook's memcache "remote markers" are set per key and per region. They send cache misses for a recently written key to the master region.`,
      section: "replication-lag",
    },
    {
      id: "monotonic-reads",
      term: "Monotonic reads",
      def: `Once you've seen a version of the data, monotonic reads never show you an older one. That's weaker than strong consistency but stronger than eventual consistency.`,
      problem: `Successive reads that hit replicas with different amounts of lag make data appear and then vanish.`,
      why: `The usual fix is to send each user's reads to the same replica, chosen by a hash of the user ID rather than at random. If that replica fails, reroute and accept one possible jump. <strong>Pinning gives monotonic reads, not fresh reads</strong>: a user pinned to a lagging follower sees stale data, just never older than before. It is <strong>independent of read-your-writes, not a weaker version of it</strong>: a pinned user may still miss their own write.`,
      ex: `Sticky replica routing by user ID. MongoDB causal sessions and Cosmos DB Session consistency bundle monotonic reads with read-your-writes, following Terry et al.'s 1994 "session guarantees". The replication-lag visualization pins to the slow follower on purpose to show the difference.`,
      section: "replication-lag",
    },
    {
      id: "consistent-prefix-reads",
      term: "Consistent prefix reads",
      def: `Consistent prefix reads show writes in the order they happened. You may see only the start of the sequence, but you'll never see a later write without the earlier ones it depends on.`,
      problem: `Partitions, or separate pieces of the data, replicate independently. A write can show up before another write it depended on.`,
      why: `Kleppmann gives a <em>fictional</em> example. Mr. Poons asks Mrs. Cake how far into the future she can see. Usually about ten seconds, she says. If the partition with the answer replicates faster than the one with the question, readers see her answer first. With one log applied in order, this can't happen. That's why it's mainly a <strong>partitioned-database</strong> problem.`,
      ex: `Send writes that depend on one another to the same partition. Kafka only promises order within a partition, so give related events the same key. Or keep track of which writes depend on which. That's happens-before here and causal consistency in Chapter 9. Cosmos DB calls one of its consistency levels "Consistent prefix".`,
      section: "replication-lag",
    },

    // --- multi-leader ---
    {
      id: "multi-leader-replication",
      term: "Multi-leader replication",
      def: `More than one node accepts writes. Each leader applies writes locally and forwards them to the others without waiting, so <strong>each leader is also a follower of the other leaders</strong>.`,
      problem: `A single leader forces every remote write across the link between datacenters and needs cross-region failover. It also can't accept writes from offline devices.`,
      why: `Multi-leader replication is also called master-master or active/active. A typical setup has one leader per datacenter and uses single-leader replication within each. Writes finish locally without waiting on a link to another datacenter. Each datacenter keeps working if another fails, with no cross-region failover. A flaky link between datacenters only delays replication. What you pay: <strong>write conflicts</strong>, plus surprises with auto-increment keys, triggers and constraints in retrofitted implementations (multi-leader support added to a database later). It is rarely worth it within a single datacenter. Offline clients are the extreme case. Every device is a leader, and its replication lag can be hours or days.`,
      ex: `Multi-leader systems include DynamoDB global tables, Cosmos DB multi-region writes, CouchDB/PouchDB offline sync, BDR / EDB Postgres Distributed, Oracle GoldenGate and Tungsten Replicator (MySQL). Two kinds of system are <em>not</em> multi-leader in this sense. Spanner, CockroachDB and YugabyteDB accept writes in any region, but route each one to its range's single consensus leader. Galera and MySQL Group Replication in multi-primary mode certify each transaction synchronously. Neither reconciles asynchronously.`,
      section: "multi-leader",
    },
    {
      id: "multi-leader-topologies",
      term: "Multi-leader topologies",
      def: `A topology is the pattern of links that leaders use to pass along writes. Common patterns are <strong>circular</strong> (a ring), <strong>star</strong> and <strong>all-to-all</strong>.`,
      problem: `With more than two leaders, writes need a path through the group. Each pattern has a failure or ordering problem.`,
      why: `In a ring, each leader sends to the next. In a star, one root sends to all the others. In both, writes pass through other nodes. Each write carries the IDs of the nodes it has visited to prevent loops; MySQL uses server IDs. One failed node can interrupt replication for others until someone reconnects the remaining nodes, often by hand.<br><br>In all-to-all, every leader sends to every other. This is more fault tolerant, but messages can overtake each other on links of different speeds. An update might arrive before the insert it modifies. Timestamps can't fix that, but tracking dependencies with version vectors can.<br><br>Implementations often handle ordering poorly. When the book was written, BDR did not provide causal ordering and Tungsten did not detect conflicts. Read the docs and test with network partitions.`,
      ex: `MySQL historically supported only circular topology for multi-leader setups (book). In CouchDB, each replication is a one-way push or pull between two databases, so you can build any graph, including all-to-all.`,
      section: "multi-leader",
    },

    // --- write-conflicts ---
    {
      id: "write-conflicts",
      term: "Write conflicts",
      def: `A write conflict can happen when two leaders update the same record before either sees the other's write. Both clients hear "OK"; the leaders discover the conflict later, when they exchange their writes.`,
      problem: `Each leader has already said "OK" by the time the conflict turns up, so neither can ask its client what to keep.`,
      why: `With a single leader, the second writer would block or abort. Making multi-leader conflict detection synchronous would throw away the reason for having multiple leaders. Not every conflict is obvious. Say two leaders insert <em>different</em> rows, each booking the same meeting room for the same time. That breaks a rule the data must obey, no double bookings, without any row-level conflict (write skew, Chapter 7).`,
      ex: `A wiki page is titled A. Alice sets it to B in Europe while Bob sets it to C in the US. If each leader applies whatever arrives last, Europe ends with C and the US with B, permanently. Bayou (Xerox PARC, 1995) used the room-booking example and attached a dependency check and a merge procedure to every write.`,
      section: "write-conflicts",
    },
    {
      id: "conflict-avoidance",
      term: "Conflict avoidance",
      def: `To avoid conflicts, send every write for a record to the same leader, such as the one in the user's home datacenter. With one leader ordering its writes, that record can't have write conflicts.`,
      problem: `Resolving conflicts after the fact is hard and often loses data. The simplest conflict to handle is one that never happens.`,
      why: `This is the most commonly recommended approach: each record gets one leader, even if the system has many. But a datacenter can fail or a user can move, so a record's home may change. Then concurrent writes are possible again. You still need a rule for what to keep.`,
      ex: `Each user has a home region that handles their writes, and other regions forward to it. Uniqueness constraints such as usernames are usually handled this way too: every claim for a name goes to one place.`,
      section: "write-conflicts",
    },
    {
      id: "conflict-resolution-strategies",
      term: "Conflict resolution strategies",
      def: `Ways to make all replicas converge on the same value:<ul><li><strong>Last write wins</strong>: the highest timestamp or ID wins.</li><li><strong>Replica-ID precedence</strong>: writes from the higher-numbered replica win.</li><li><strong>Merge</strong> the values, for example "B/C".</li><li><strong>Record the conflict and resolve it later</strong> in application code, or by asking the user.</li><li>Merge automatically with <strong>CRDTs</strong> or <strong>operational transformation</strong>.</li><li>Run a <strong>custom handler</strong>, either <strong>on write</strong> or <strong>on read</strong>. On write, the handler runs in the background as soon as a conflict shows up in the replication stream. On read, all versions are stored and returned to the next reader, who writes back a resolution.</li></ul>`,
      problem: `Without a shared deterministic rule, replicas that saw conflicting writes in different orders never converge.`,
      why: `Getting all copies to agree doesn't mean keeping every write. Last write wins and replica precedence can silently drop writes the client was told were saved. Most rules work on one row or document at a time. A transaction that wrote several rows can end up with only some of its changes kept.`,
      ex: `Bucardo lets you write conflict handlers in Perl. It runs them on write. CouchDB deterministically picks a winning revision but keeps the losers in <code>_conflicts</code> for the application to merge on read. Cosmos DB defaults to LWW on a timestamp or numeric property, or runs a custom merge stored procedure. DynamoDB global tables use LWW in their original multi-Region eventually consistent mode.`,
      section: "write-conflicts",
    },
    {
      id: "operational-transformation",
      term: "Operational transformation (OT)",
      def: `Operational transformation adjusts concurrent edits to a sequence, such as a line of text, so every copy ends up the same. For example, it shifts the position of one user's insert to account for another user's insert.`,
      problem: `Letting only one person edit a document at a time is too slow for live collaboration. But if you apply edits at their original positions in different orders, you can corrupt the text.`,
      why: `In practice OT uses a <strong>central server</strong> to order edits. It feels multi-leader because clients apply their own edits right away. A client adjusts incoming edits to account for local edits the server hasn't confirmed yet. Sequence CRDTs solve the same problem without a central ordering server. RGA and the types in Automerge and Yjs are examples.`,
      ex: `Two users edit "Hello world". One inserts three characters at position 5 while the other concurrently inserts at position 10. On any replica that has already applied the first insert, the second must be transformed to position 13, or its text lands in the wrong place. Google Docs and Etherpad use OT. Google described Docs' OT-based collaboration on its Drive blog in 2010.`,
      section: "write-conflicts",
    },

    // --- leaderless-quorums ---
    {
      id: "leaderless-replication",
      term: "Leaderless replication",
      def: `No replica is the leader. The client, or a node called a coordinator that works for it, sends each write to several replicas at once and asks several replicas for each read.`,
      problem: `Leader failover is a window of unavailability and possible data loss, and some applications must always accept writes. Amazon's shopping cart had to keep "add to cart" working through server and datacenter failures.`,
      why: `The coordinator doesn't put writes in order. Version numbers show which read reply is newest. With no leader, there's no failover: a write succeeds if enough replicas confirm it, whichever ones they are. Waiting for only the fastest w of n replies hides a slow replica; Dynamo targeted the 99.9th percentile. Replicas that were down miss writes and need repair. Concurrent writes are routine, and consistency is probabilistic.`,
      ex: `Amazon's Dynamo paper (2007) popularized the design. Dynamo-style stores include Cassandra, Riak and Voldemort. Cassandra lets each query choose a consistency level: ONE, QUORUM, LOCAL_QUORUM, ALL, ANY and others. <strong>Amazon DynamoDB is not.</strong> Despite the name, it elects a leader per partition with Multi-Paxos, as described in a 2022 USENIX ATC paper. Aurora uses quorum writes (4 of 6) in its storage layer, beneath a single-writer database.`,
      section: "leaderless-quorums",
    },
    {
      id: "quorum",
      term: "Quorum (w + r > n)",
      def: `A quorum is the minimum number of replicas that must reply before a read or write can finish. A write waits for <em>w</em> replies and a read waits for <em>r</em>, out of <em>n</em> copies of the key.`,
      problem: `Replicas can be down or behind, but a reader needs at least one reply from a replica with the latest write. The basic Dynamo model sends requests to all n replicas of the key. Partitioning decides where those copies are; n isn't the whole cluster.`,
      why: `If <strong>w + r &gt; n</strong>, at least one node must be in both the read and the write group. Under normal conditions, that gives the reader at least one reply with the latest successful write. <br><br>The same numbers tell you how many failures you can handle. Writes survive n − w unavailable replicas, and reads survive n − r. Two common choices: n = 3 with w = r = 2 tolerates one node down, and n = 5 with w = r = 3 tolerates two. With w = n and r = 1, reads are cheap but one node down blocks writes.<br><br>Quorum overlap alone doesn't give linearizability. See limits of quorum consistency for sloppy quorums, concurrent writes and partial failures.`,
      ex: `The Dynamo paper names (N, R, W) = (3, 2, 2) as a common configuration. Cassandra QUORUM writes and reads at replication factor 3 give the same overlap. Aurora's storage uses n = 6, w = 4, r = 3 across three AZs.`,
      section: "leaderless-quorums",
    },
    {
      id: "read-repair-anti-entropy",
      term: "Read repair & anti-entropy",
      def: `<strong>Read repair</strong> copies the newest value back to replicas that returned an older one. <strong>Anti-entropy</strong> compares replicas in the background and copies missing data in no particular order, sometimes after a long delay.`,
      problem: `In a leaderless store, a replica that's down misses writes. There's no leader's log to replay them in order, so without repair the copy would stay out of date.`,
      why: `Dynamo and Cassandra use <strong>Merkle trees</strong>, or trees of hashes for ranges of keys. They compare the hashes and send data only for the ranges that differ. Read repair fixes only keys that are read, and only on the replicas involved in that read. Rarely read keys need anti-entropy or they stay under-replicated. Repair also has a deadline: it must finish within the tombstone grace period, or deleted data comes back.`,
      ex: `Cassandra repairs disagreeing replicas during reads and through <code>nodetool repair</code>, which uses Merkle trees. Cassandra 4.0 removed the probabilistic <code>read_repair_chance</code> options. Voldemort had no anti-entropy when the book was written. Cassandra operators run repair at least once every <code>gc_grace_seconds</code> (10 days by default).`,
      section: "leaderless-quorums",
    },

    // --- quorum-limits ---
    {
      id: "limits-of-quorum-consistency",
      term: "Limits of quorum consistency",
      def: `Even when the math says a read and a write must share a replica, the read can still return old data. Requiring more or fewer replies changes the odds, but can't guarantee every read sees the latest completed write.`,
      problem: `Teams treated w + r &gt; n as a strong-consistency guarantee and were surprised by stale and lost data.`,
      why: `A sloppy quorum can count replies from stand-ins that a read won't contact. A read can also return old data while a write is in progress, or when last write wins (LWW) drops a concurrent write. A partly failed write that isn't rolled back, or a replica restored from an old copy, can also break the guarantee.<br><br>Dynamo-style stores are built for workloads that tolerate eventual consistency. You generally don't get read-your-writes, monotonic reads or consistent prefix either. Even Cassandra's synchronous read repair on QUORUM reads is not linearizable when concurrent writes are resolved by LWW. Compare-and-set needs Cassandra's Paxos-based lightweight transactions.`,
      ex: `Probabilistically Bounded Staleness (Bailis et al., VLDB 2012) modeled how often Dynamo-style reads are stale. It took n, r, w and latency distributions as inputs, which put a number on "eventual". Jepsen's 2013 analyses showed Riak and Cassandra, when configured with LWW, losing acknowledged writes during partitions. Riak with siblings or CRDTs kept them.`,
      section: "quorum-limits",
    },
    {
      id: "sloppy-quorum-hinted-handoff",
      term: "Sloppy quorum & hinted handoff",
      def: `A <strong>sloppy quorum</strong> lets other nodes stand in when too few of a key's usual replicas are reachable. With <strong>hinted handoff</strong>, a stand-in holds a write for the node it couldn't reach and delivers it when that node returns.`,
      problem: `During a network partition, a client may reach plenty of nodes but too few of the key's n home nodes. A strict quorum would reject the writes.`,
      why: `A sloppy quorum still needs w write confirmations and r read replies, but it can count replies from outside the home set. Dynamo sends a write for an unreachable node to the next healthy one on the key's preference list. The stand-in counts toward w and stores a <strong>hint</strong> naming the intended recipient.<br><br>This keeps more writes available. But w + r &gt; n no longer guarantees overlap, because the stand-ins may not be in the read set. So it assures <strong>durability, not fresh reads</strong>. Hints can be lost if the stand-in dies, so anti-entropy remains the backstop. The book's analogy: if you're locked out of your house, you sleep on the neighbor's couch.`,
      ex: `According to the book, sloppy quorums are on by default in Riak. Cassandra stores hints for down replicas for up to <code>max_hint_window</code> (3 hours by default). Hints don't count toward consistency levels, with one exception: ANY, where a write may be acknowledged with only a hint stored. That is what the book means by sloppy quorums being disabled by default in Cassandra.`,
      section: "quorum-limits",
    },

    // --- concurrent-writes ---
    {
      id: "last-write-wins",
      term: "Last write wins (LWW)",
      def: `With last write wins (LWW), replicas keep the write with the highest timestamp or unique ID. All copies agree, but the system silently drops the other concurrent writes, even ones it confirmed.`,
      problem: `Replicas that receive concurrent writes in different orders would diverge forever unless they all pick the same winner. LWW is the cheapest rule that gives them all the same answer. If clocks disagree, even writes that aren't concurrent can be lost.`,
      why: `It buys convergence at the cost of durability: only one of several acknowledged concurrent writes survives, and nobody gets an error. That is fine for caches or data where losing some updates is acceptable. The only safe way to use an LWW store is to write each key once and treat it as immutable. Cassandra recommends a UUID key per write for this reason.`,
      ex: `Cassandra resolves every regular cell by write timestamp and has no siblings. Elements of non-frozen collections are separate cells, and counters use a separate mechanism. Riak makes LWW optional. DynamoDB global tables (original multi-Region eventually consistent mode) and Cosmos DB's default conflict policy use LWW. Jepsen (2013) showed acknowledged writes lost this way under partitions.`,
      section: "concurrent-writes",
    },
    {
      id: "happens-before",
      term: "Happens-before relationship",
      def: `Operation A happens before B if B knew about A, depended on it or built on it. If neither saw or depended on the other, they're <strong>concurrent</strong>, no matter what time the clocks show.`,
      problem: `To decide whether a write may overwrite another or must be kept as a conflict, a database needs causality. Timestamps can't tell "later and aware" from "later but unaware".`,
      why: `There are exactly three cases: A happens before B, B happens before A, or the writes are concurrent. In the first case, B may overwrite A. In the concurrent case, keep or merge both. Even two writes an hour apart are concurrent if network delays meant neither saw the other. This idea is behind version vectors, and behind causal consistency and Lamport timestamps in Chapter 9.`,
      ex: `A client reads a shopping cart and then writes: its write happens after everything it read. Another client that writes without having seen that value is concurrent with it, even if its write arrives later. A reply to a message happens after the message, which is the consistent-prefix example again.`,
      section: "concurrent-writes",
    },
    {
      id: "concurrent-writes-version-vectors",
      term: "Concurrent writes / version vectors",
      def: `A <strong>version vector</strong> is a set of counters, one per replica, that tracks which previous writes a version includes. The store uses it to tell when one write replaces another and when it needs to keep both.`,
      problem: `Replicas receive concurrent writes in different orders. If each copy keeps whichever write arrived last, they never agree. Timestamps can't tell concurrent writes from sequential ones.`,
      why: `With <strong>one replica</strong>, a <strong>version number</strong> per key goes up with each write. A read returns all current values plus the version, and the next write carries the version it was based on. The server replaces values at or below that version. It keeps newer ones as siblings, or values stored side by side.<br><br>With <strong>several replicas</strong>, compare the vectors entry by entry. A vector dominates another if each counter is at least as high and at least one is higher. The vector that dominates is newer. If each vector is higher somewhere, the writes are concurrent.<br><br>The client must send back the version vector it read when it writes. Riak calls this the <strong>causal context</strong>. It tells the store which values the new write supersedes, and it makes reading from one replica and writing to another safe. Riak 2.0 uses <strong>dotted version vectors</strong> to avoid "sibling explosion". Version vectors compare the state of replicas. Vector clocks order events. The two are not quite the same, although the Dynamo paper called its mechanism "vector clocks". See Chapter 9.`,
      ex: `In the book's shopping cart, five interleaved writes from two clients leave the server holding siblings v4 [eggs, milk, ham] and v5 [milk, flour, eggs, bacon]. Nothing is lost. As a comparison, {A:2, B:1} and {A:1, B:2} are concurrent, while {A:2, B:2} dominates both.`,
      section: "concurrent-writes",
    },
    {
      id: "siblings",
      term: "Siblings",
      def: `Riak calls concurrent versions of the same key siblings: the database keeps them side by side and returns them together on a read. The app merges them and writes back the result with the causal context that identifies the versions it saw.`,
      problem: `Picking one of several concurrent values loses data. Keeping all of them preserves every acknowledged write until a merge can happen.`,
      why: `No acknowledged write is silently dropped, but the burden moves to the application. A union merge works for adds, but removals need tombstones or the removed items reappear. Without dotted version vectors, siblings can pile up.`,
      ex: `Riak with <code>allow_mult = true</code> returns all siblings plus a causal context. CouchDB keeps losing revisions in <code>_conflicts</code>. Dynamo's shopping cart merged siblings by union and accepted that deleted items could come back.`,
      section: "concurrent-writes",
    },
    {
      id: "crdts",
      term: "CRDTs (conflict-free replicated data types)",
      def: `A CRDT is a data structure that replicas can update independently and merge automatically. Copies that have received the same updates are guaranteed to end up with the same data.`,
      problem: `Merging siblings by hand in application code is error-prone: removed items reappear and counters double count. Data types that merge themselves remove that burden.`,
      why: `<strong>State-based</strong> CRDTs merge whole states. The merge is commutative, associative and idempotent: order, grouping and duplicates don't change the result. Replicas can exchange states in any order and any number of times.<br><br><strong>Operation-based</strong> CRDTs broadcast operations. Concurrent operations must give the same result in either order. Delivery must be reliable and respect causal order: an operation arrives after the ones it depends on.<br><br>Each CRDT is built to follow a specific merge rule. An <strong>OR-Set</strong> tags each add uniquely, and a remove deletes only the tags it has observed. So a concurrent add survives: add wins. Item-level tombstones would make the removal win instead. Convergent is not the same as lossless. An LWW-Register is a CRDT that still drops concurrent writes. CRDTs also have costs. Their metadata, such as tags, tombstones and per-replica entries, needs garbage collection. And rules that need coordination can't be enforced by merging alone, for example a balance that must stay ≥ 0 or usernames that must be unique.`,
      ex: `Examples include G-Counter, PN-Counter, OR-Set, LWW-Register and sequence types for text, such as RGA. Riak 2.0 has CRDTs for counters, sets, maps, registers and flags. Redis Enterprise Active-Active uses CRDTs, as do Automerge and Yjs for local-first and collaborative apps. SoundCloud's Roshi is an LWW-element-set on Redis. Figma is CRDT-<em>inspired</em> but server-authoritative, with LWW per property. It is not a true CRDT system. In the <a href="#/viz/ch5/concurrent-writes">concurrent-writes visualization</a>, set <strong>Server keeps</strong> to <strong>OR-Set CRDT</strong> and play <strong>remove vs re-add</strong>.`,
      section: "concurrent-writes",
    },
    {
      id: "tombstones",
      term: "Tombstones (deletion markers)",
      def: `A tombstone is a record that says a key or item was deleted, with a version or timestamp. It distinguishes a deletion from a value that hasn't arrived yet.`,
      problem: `In a leaderless or multi-leader store, a replica that missed a delete still holds the value. Without a marker, a union merge or repair can mistake the missing value on replicas that applied the delete for data that hasn't arrived. Then it copies the deleted data back.`,
      why: `Tombstones turn a deletion into a write that merges, read repair and anti-entropy can recognize. Keep the marker until every replica has seen it. It costs space and read time until it's removed, but removing it too early brings deleted data back. How long you keep it depends on how often you run repair. Cassandra uses <code>gc_grace_seconds</code>, which defaults to 10 days.`,
      ex: `In Cassandra, a replica that missed a delete and isn't repaired within <code>gc_grace_seconds</code> (864,000 s) can bring deleted rows back as "zombie" data. In a shopping cart stored as siblings, a removed item without a tombstone returns on the next union merge. OR-Sets keep removed tags as tombstones that eventually need garbage collection.`,
      section: "concurrent-writes",
    },
  ],

  // ------------------------------------------------------------------
  // CHEATSHEET
  // ------------------------------------------------------------------
  cheatsheet: [
    {
      title: "Three replication architectures",
      type: "table",
      headers: ["", "Single-leader", "Multi-leader", "Leaderless"],
      rows: [
        ["Writes go to", "The leader only", "Any leader (usually one per region, or every offline device)", "Several replicas in parallel (client or coordinator)"],
        ["Who orders writes", "The leader's log (a follower holds a prefix of it)", "No global order; each leader orders its own", "No order; version numbers or vectors per key"],
        ["Conflict handling", "None needed (writes serialized)", "Required: avoidance, last write wins (LWW), merge, CRDTs", "Routine: siblings plus merge, or LWW"],
        ["Failover", "Needed, and risky: lost writes at the end of the log, split brain", "Failover within a datacenter only; no cross-datacenter failover", "Not needed (no leader)"],
        ["Write latency across regions", "Cross-region round trip to the leader", "Local", "Local quorum, for example Cassandra LOCAL_QUORUM"],
        ["Tolerates a datacenter outage", "Only after failing over to another region", "Yes, each datacenter keeps accepting writes", "Yes, if enough replicas remain for w and r"],
        ["Read freshness", "Leader reads are current; follower reads lag", "Current only for writes made at that leader", "Probabilistic (w + r > n). Never linearizable on its own"],
        ["Main risk", "Failover data loss, split brain", "Conflicts. LWW silently loses writes", "Stale reads, LWW data loss, repair debt (replicas still waiting to be repaired)"],
        ["Typical use", "Most OLTP (transaction-processing) databases, Kafka", "Multi-region active-active, offline clients, collaboration", "Always-writable, high-availability stores"],
        ["Examples", "PostgreSQL, MySQL, MongoDB, Kafka partitions, Raft stores", "CouchDB, BDR / EDB Postgres Distributed, DynamoDB global tables, Cosmos DB multi-region writes", "Dynamo (2007), Cassandra, Riak, Voldemort. Not DynamoDB (leader per partition)"],
      ],
      note: "Multi-leader in the book's sense means each region commits locally and reconciles later. Spanner, CockroachDB and YugabyteDB accept writes everywhere but route each one to a single consensus leader, so they are leader-based.",
    },
    {
      title: "Choosing a replication approach",
      type: "table",
      headers: ["If you need", "Choose", "And accept"],
      rows: [
        ["Correctness first (ledger, inventory), simple reasoning", "Single leader with majority or semi-sync commit, and failover that uses fencing and a majority-elected new leader", "Higher write latency. Writes pause during an election"],
        ["Massive read scaling with tolerable staleness", "Single leader with async read replicas, optionally with caches", "Replication lag. Add read-your-writes for users who write"],
        ["Local writes in several regions; survive a region outage", "Multi-leader with a conflict strategy (home region, CRDTs, LWW)", "Conflicts. No cross-region uniqueness without coordination"],
        ["Offline clients or real-time collaboration", "Client-side multi-leader with CRDTs or operational transformation (OT)", "Merge rules you must design. Metadata growth"],
        ["Always-writable, append-heavy, multi-datacenter ingestion", "Leaderless (Cassandra, Riak) with tuned w and r", "Eventual consistency. Repair operations. LWW only on write-once keys"],
        ["Linearizable compare-and-set or global uniqueness", "Consensus (Raft/Paxos): etcd, Spanner, CockroachDB, Cassandra lightweight transactions (LWT)", "Majority round trips on every write"],
      ],
    },
    {
      title: "Sync vs semi-sync vs async",
      type: "table",
      headers: ["Mode", "Durability on leader loss", "Write latency", "One slow or dead follower", "Example"],
      rows: [
        ["Fully synchronous (all followers)", "No acknowledged write lost", "Leader + slowest follower's round trip", "Slow: every write slows. Dead: all writes block", "Rarely used for every follower"],
        ["Semi-sync (book): one sync, re-designated on failure", "Every acked write on at least 2 nodes", "Leader + one follower's round trip", "Another follower becomes synchronous", "PostgreSQL <code>synchronous_<wbr>standby_<wbr>names = 'FIRST 1 (s1, s2)'</code>"],
        ["Quorum commit: wait for any k followers", "Acked writes on at least k + 1 nodes", "The k-th fastest follower", "Hidden while k others respond", "PostgreSQL 'ANY 1 (s1, s2)'; Raft majority; MongoDB w:majority"],
        ["MySQL semi-sync", "On 2 nodes, until it silently falls back", "Leader + fastest replica's ack", "After <code>rpl_semi_sync_<wbr>master_timeout</code> (10 s) reverts to async", "MySQL lossless semi-sync (AFTER_SYNC)"],
        ["Asynchronous", "Unreplicated tail lost on failover", "Leader only", "No effect on writes; that follower just lags", "PostgreSQL and MySQL defaults; Kafka acks=1"],
      ],
      note: "PostgreSQL never falls back: with synchronous standbys configured and none available, commits wait. Synchronous latency = leader commit + slowest round trip among the followers you wait for. So waiting for all of them exposes you to tail latency (Chapter 1).",
    },
    {
      title: "PostgreSQL synchronous_commit ladder",
      type: "table",
      headers: ["Setting", "Client gets OK after", "Lost if leader dies before replication?", "Read on sync standby sees it?"],
      rows: [
        ["off", "Local WAL write, not yet flushed (async commit)", "Yes; even a local crash can lose the last few commits", "Not guaranteed"],
        ["local", "Local WAL flush only", "Yes (standby not awaited)", "Not guaranteed"],
        ["remote_write", "Standby received it and handed it to its OS (not flushed)", "No, unless the standby's OS crashes too", "Not guaranteed"],
        ["on (default)", "Standby flushed the WAL to disk", "No", "Not guaranteed (replayed later)"],
        ["remote_apply (9.6+)", "Standby replayed it", "No", "Yes"],
      ],
      note: "These levels matter only when synchronous_standby_names is set. Otherwise local, remote_write, on and remote_apply all just wait for the local flush.",
    },
    {
      title: "Failover hazards",
      type: "list",
      items: [
        "<strong>Detection is a timeout</strong>: it can't tell dead from paused, overloaded or cut off by the network. The book's example is 30 s. MongoDB's <code>electionTimeoutMillis</code> defaults to 10 s.",
        "<strong>Lost async tail</strong>: writes the old leader acknowledged but never replicated are discarded. MongoDB rollback and Kafka unclean leader election are examples.",
        "<strong>External systems disagree</strong>: in GitHub's 2012 incident, a lagging follower reused auto-increment keys that Redis also stored. As a result, some private data was shown to the wrong users.",
        "<strong>Split brain</strong>: two leaders accept writes. Prevent it with majority election plus fencing tokens or leases. STONITH can shut down both nodes if poorly designed.",
        "<strong>Timeout tuning</strong>: too short causes needless failovers during load spikes, which worsen the overload. Too long means a long outage.",
        "<strong>Picking the successor</strong>: choose the most up-to-date replica. Refusing to promote a replica that lags too far (Patroni <code>maximum_lag_on_failover</code>) trades availability for durability.",
        "<strong>The old leader returns</strong>: it must be demoted. Discard or reconcile the part of its log that differs from the new leader's. pg_rewind and MongoDB rollback files help here.",
        "<strong>Clients must move</strong>: DNS, proxies and connection pools must stop sending writes to the old leader.",
      ],
    },
    {
      title: "Replication log formats",
      type: "table",
      headers: ["Format", "What is shipped", "Pros", "Cons", "Examples"],
      rows: [
        ["<span style='white-space:nowrap'>Statement-based</span>", "SQL statements (INSERT, UPDATE, DELETE)", "Compact and human-readable", "Nondeterministic functions (UUID(), SYSDATE(), the book's NOW() and RAND()), order-dependent statements, and trigger or UDF (user-defined function) side effects", "VoltDB (deterministic only); MySQL before 5.1 and MIXED mode"],
        ["<span style='white-space:nowrap'>WAL shipping</span> (physical)", "The engine's own log: bytes changed in disk pages", "Exact replay. Reuses an existing log", "Tied to the storage format and major version, so no mixed-version upgrades. Unreadable by other systems. High bandwidth", "PostgreSQL streaming replication, Oracle redo"],
        ["Logical <span style='white-space:nowrap'>(row-based)</span>", "Per-row changes (insert values, delete key, update key + new values) plus a commit record", "Independent of version and engine. Feeds CDC (change data capture) consumers", "Bulk updates log every row. Needs primary keys or full row images. DDL (schema changes) handled separately in PostgreSQL", "MySQL ROW binlog (default since 5.7.7), PostgreSQL logical replication (10+), MongoDB oplog"],
        ["<span style='white-space:nowrap'>Trigger-based</span> (application)", "Changes captured by triggers into a change table (or read from the log by a tool) and applied elsewhere", "Replicate subsets, across products, with custom conflict logic", "Higher overhead; more bugs and limitations", "Bucardo, Databus, Slony-I; Oracle GoldenGate reads the log"],
      ],
    },
    {
      title: "Replication-lag anomalies and fixes",
      type: "table",
      headers: ["Guarantee", "Anomaly without it", "Fix", "Real-world implementation"],
      rows: [
        ["<span style='white-space:nowrap'>Read-your-writes</span>", "Users can't see the write they just saved", "Read user-editable data from the leader. Read from the leader for a window after a write. Pass log-position (LSN or GTID) tokens", "Rails 6 (2 s example window), MongoDB causal sessions, Cosmos DB session tokens, MediaWiki ChronologyProtector, Facebook remote markers (per key, per region)"],
        ["Cross-device <span style='white-space:nowrap'>read-your-writes</span>", "Saved on phone, missing on laptop", "Store the last-write position per user server-side; route all of a user's devices to one region", "Central session or position store"],
        ["Monotonic reads", "Data appears, then vanishes on refresh", "Pin each user to one replica (hash of user ID); reroute on failure", "Sticky replica routing; session consistency levels"],
        ["Consistent prefix", "An answer is visible before its question", "Keep causally related writes in one partition, or track causal dependencies", "Kafka same-key partitioning; Cosmos DB Consistent prefix level"],
      ],
      note: "Pinning gives monotonic reads, not fresh reads. The guarantees are independent of each other, and products bundle them as session consistency (Terry et al., 1994).",
    },
    {
      title: "Measuring replication lag",
      type: "list",
      items: [
        "Leader-based: lag = the leader's log position minus the replica's replayed position (bytes), or the age of the last replayed commit (time).",
        "PostgreSQL: on the primary, <code>pg_stat_replication</code> shows the sent, write, flush and replay LSNs, and since v10 also <code>write_lag</code>, <code>flush_lag</code> and <code>replay_lag</code>. On a standby, use <code>pg_last_wal_replay_lsn()</code> and <code>pg_last_xact_replay_timestamp()</code>.",
        "MySQL: <code>Seconds_Behind_Source</code> is derived from event timestamps. Before 8.0.22 it was called <code>Seconds_Behind_Master</code>. It reads 0 when the receiver thread is the one behind, and NULL when replication has stopped. So prefer a heartbeat row, updated every second on the leader (pt-heartbeat).",
        "Bytes behind and seconds behind can disagree. An idle primary makes time-based lag look large, while a burst of big writes makes byte lag spike.",
        "Alert both on a threshold <em>and</em> on replication having stopped. Remove over-lagged replicas from the read pool.",
        "Leaderless stores have no position to subtract. Watch pending hints, read-repair rates and repair completion, and estimate staleness with PBS (Probabilistically Bounded Staleness, Bailis et al.).",
      ],
    },
    {
      title: "Multi-leader topologies",
      type: "table",
      headers: ["Topology", "How writes flow", "If one node fails", "Ordering risk"],
      rows: [
        ["<span style='white-space:nowrap'>Circular</span>", "Each leader forwards to the next in a ring", "The ring breaks until reconfigured (often manually)", "Writes are tagged with the IDs of visited nodes, which stops infinite loops"],
        ["Star (tree)", "A root forwards to every other leader", "Root failure stops propagation between the others", "Same loop prevention, but longer paths"],
        ["<span style='white-space:nowrap'>All-to-all</span>", "Every leader sends to every other", "The others keep replicating", "Messages overtake each other (an update arrives before its insert). Needs causal tracking, for example version vectors"],
      ],
    },
    {
      title: "Handling concurrent writes",
      type: "table",
      headers: ["Approach", "How it works", "Loses data?", "Cost / limits", "Used by"],
      rows: [
        ["Conflict avoidance", "Route each record's writes to one home leader", "No, while the home is stable", "Breaks on region failover or when a user moves", "Home-region designs"],
        ["Last write wins (LWW)", "Keep the highest timestamp (or ID)", "Yes. Silently drops concurrent acknowledged writes, and clock skew can drop later ones", "Cheap. Safe only for write-once, immutable keys", "Cassandra, DynamoDB global tables (original mode), Cosmos DB default"],
        ["Version vectors + siblings", "Keep concurrent values; the app merges on read and writes back", "No", "Application merge code. Tombstones for removals", "Riak (allow_mult), CouchDB _conflicts"],
        ["CRDTs", "Data types that merge automatically so copies agree", "Depends on the merge rule. An LWW-Register still drops writes", "Metadata grows and needs cleanup. Can't enforce global rules that need coordination", "Riak data types, Redis Active-Active, Automerge, Yjs"],
        ["<span style='white-space:nowrap'>Operational</span> <span style='white-space:nowrap'>transformation</span>", "Transform concurrent edits (shift positions) in a server-defined order", "No", "Central server. Tricky to get right", "Google Docs, Etherpad"],
        ["Custom handler", "Runs on write (in the background) or on read (the app or user decides)", "Depends on the code", "Works per row or document, not per transaction", "Bucardo (on write), CouchDB (on read), Cosmos DB stored procedure"],
      ],
    },
    {
      title: "Quorum math",
      type: "list",
      items: [
        "For each key, n counts its replicas rather than the whole cluster. A write needs w confirmations, and a read waits for r replies.",
        "Requests go to all n replicas. w and r are how many replies you wait for. Cassandra optimizes reads by sending one data request plus digest requests.",
        "<strong>If w + r &gt; n</strong>, read and write sets overlap, so at least one reply has the latest successful write (under normal conditions).",
        "Writes tolerate n − w unavailable replicas. Reads tolerate n − r.",
        "Majority quorum: <span class=\"mono\">w = r = ⌊n/2⌋ + 1</span>. With n = 3 and w = r = 2, you can lose 1 replica. With n = 5 and w = r = 3, you can lose 2.",
        "w + r ≤ n: faster and more available, but stale reads are likely.",
        "w = n: any single node down blocks writes. r = 1: cheapest reads.",
        "Still stale even with w + r &gt; n:<ul><li>sloppy quorum (the write sits on stand-ins)</li><li>concurrent writes resolved by LWW</li><li>a write concurrent with the read</li><li>a failed write (fewer than w acks) that is not rolled back</li><li>a replica holding the new value restored from a stale copy</li></ul>",
      ],
      note: "Sloppy quorum breaks this guarantee, so use it with care. Quorums alone never give linearizability.",
    },
    {
      title: "Quorum configurations at a glance",
      type: "table",
      headers: ["n / w / r", "w + r > n?", "Writes survive", "Reads survive", "Notes"],
      rows: [
        ["3 / 2 / 2", "Yes (4 > 3)", "1 node down", "1 node down", "Balanced default in the Dynamo paper. Cassandra QUORUM at replication factor 3"],
        ["3 / 3 / 1", "Yes (4 > 3)", "0 nodes down", "2 nodes down", "Read-heavy; any node down blocks writes"],
        ["3 / 1 / 3", "Yes (4 > 3)", "2 nodes down", "0 nodes down", "Write-heavy; any node down blocks reads"],
        ["3 / 1 / 1", "No (2 ≤ 3)", "2 nodes down", "2 nodes down", "Lowest latency; stale reads likely (Cassandra ONE/ONE)"],
        ["5 / 3 / 3", "Yes (6 > 5)", "2 nodes down", "2 nodes down", "Tolerates two failures"],
        ["6 / 4 / 3", "Yes (7 > 6)", "2 nodes down", "3 nodes down", "Aurora storage: 2 copies in each of 3 AZs"],
      ],
    },
    {
      title: "Leaderless repair mechanisms",
      type: "table",
      headers: ["Mechanism", "What it fixes", "When it runs", "Limits"],
      rows: [
        ["Read repair", "Stale replicas that answered a read", "During reads, when replies disagree", "Only keys that are read, only the replicas involved"],
        ["Hinted handoff", "Writes a node missed while it was down", "When the node comes back", "Hints expire (Cassandra max_hint_window, 3 h) or die with the stand-in"],
        ["Anti-entropy (Merkle trees)", "Any divergence, including keys that are never read", "Background or scheduled (nodetool repair)", "No write order. Expensive. Must finish within gc_grace_seconds"],
      ],
    },
    {
      title: "Comparing version vectors",
      type: "note",
      body: `<p><span class="formula">A ≤ B  ⇔  A[i] ≤ B[i] for every replica i</span></p>
<ul>
<li><strong>A ≤ B and A ≠ B</strong>: B happened after A, so B may overwrite A.</li>
<li><strong>Neither A ≤ B nor B ≤ A</strong>: the writes are concurrent; keep both as siblings and merge.</li>
<li>Example: {A:2, B:1} vs {A:1, B:2} are concurrent, and {A:2, B:2} dominates both.</li>
<li>The client sends back the vector it read. The store discards exactly the values that vector covers.</li>
<li>With one replica this reduces to the book's per-key <strong>version number</strong>.</li>
</ul>`,
    },
    {
      title: "Defaults and numbers worth knowing",
      type: "list",
      items: [
        "Replication lag: normally a fraction of a second; seconds to minutes under load or network trouble.",
        "PostgreSQL streaming replication is asynchronous by default. With synchronous standbys configured, it blocks commits rather than falling back when none is available.",
        "MySQL semi-sync waits for 1 replica and falls back to async after 10 s (<code>rpl_semi_sync_master_timeout</code> = 10000 ms). AFTER_SYNC has been the default since 5.7. The variables were renamed <code>rpl_semi_sync_source_*</code> in 8.0.26.",
        "MySQL <code>binlog_format = ROW</code> has been the default since 5.7.7.",
        "MongoDB: the default write concern has been w:majority since 5.0. Causally consistent sessions arrived in 3.6. <code>electionTimeoutMillis</code> defaults to 10 s.",
        "Kafka: the producer has defaulted to acks=all (with idempotence) since 3.0. <code>unclean.leader.election.enable</code> has defaulted to false since 0.11.",
        "Cassandra: <code>max_hint_window</code> defaults to 3 h. <code>gc_grace_seconds</code> defaults to 864,000 s (10 days). Cassandra removed <code>read_repair_chance</code> in 4.0.",
        "DynamoDB: reads are eventually consistent unless requested otherwise; a strongly consistent read costs 2x the read capacity.",
        "Amazon S3: strong read-after-write consistency since December 2020.",
        "Aurora: 6 copies across 3 AZs, write quorum 4/6, read quorum 3/6.",
        "Elasticsearch 7.0 (2019): automatic master quorum replaced <code>minimum_master_nodes</code>.",
      ],
    },
    {
      title: "Myths to unlearn",
      type: "list",
      items: [
        "<strong>Replication scales writes</strong>: no, every replica applies every write. To scale writes, partition (Chapter 6).",
        "<strong>Replicas are backups</strong>: no, they replicate a bad DELETE within milliseconds. Keep point-in-time backups and test restores.",
        "<strong>w + r &gt; n means strong consistency</strong>: no. It isn't linearizable, and several edge cases still return stale data.",
        "<strong>Synchronous replication makes follower reads fresh</strong>: PostgreSQL <code>on</code> means flushed, not applied. Only <code>remote_apply</code> guarantees it.",
        "<strong>Semi-sync guarantees two copies</strong>: MySQL's silently falls back to async after its timeout.",
        "<strong>Monotonic reads is a weaker read-your-writes</strong>: no, the two guarantees are independent.",
        "<strong>Amazon DynamoDB is Dynamo-style</strong>: no, it has one leader per partition, elected with Multi-Paxos.",
        "<strong>Kafka acks=all means all replicas</strong>: it means all <em>current</em> in-sync replicas, which can shrink to the leader alone. min.insync.replicas is what bounds durability.",
        "<strong>A sloppy quorum writes to any n reachable nodes</strong>: it still needs w acks; they may come from stand-ins outside the home set.",
        "<strong>Writes in every region means multi-leader</strong>: Spanner and CockroachDB route each write to one consensus leader.",
        "<strong>Cassandra keeps siblings</strong>: no, it resolves every regular cell by LWW.",
        "<strong>Google Docs and Figma are CRDT systems</strong>: Docs uses OT with a central server; Figma is server-authoritative with LWW per property.",
      ],
    },
  ],

  // ------------------------------------------------------------------
  // INTERVIEW (grouped by section order)
  // ------------------------------------------------------------------
  interview: [
    // --- why-replicate ---
    {
      id: "q01",
      q: "Compare single-leader, multi-leader, and leaderless replication.",
      diff: "medium",
      section: "why-replicate",
      a: `<p>Start with <strong>who can accept a write</strong>: one leader, several leaders or any set of replicas that can meet the write quorum. That choice shapes the tradeoffs.</p>
<ul>
<li><strong>Single-leader</strong>: one node orders all writes and streams its log to followers. That avoids write conflicts and makes the system easier to reason about. Reads scale with the number of replicas, but every write goes through one node in one region. Followers can lag. During failover, you can lose async writes or end up with split brain. Examples: PostgreSQL, MySQL, MongoDB replica sets, Kafka partitions, Raft-based stores.</li>
<li><strong>Multi-leader</strong>: several nodes accept writes and copy them to each other without waiting. Typically there's one leader per datacenter or offline device. Writes stay local, so each region survives the others' outages and devices can work offline. You need a consistent way to handle <strong>write conflicts</strong>: avoidance, last write wins (LWW), merging or CRDTs. Examples: CouchDB, DynamoDB global tables, Cosmos DB multi-region writes, BDR.</li>
<li><strong>Leaderless</strong>: the client or a coordinator writes to several replicas in parallel and reads from several too. If w + r &gt; n, the read and write sets overlap. There's no failover, and a slow node can be tolerated if enough others reply. Conflicts are routine, so the store keeps siblings or uses LWW. Replicas need repair, and consistency is probabilistic: it isn't linearizable. Examples: Dynamo, Cassandra, Riak, Voldemort. <strong>Amazon DynamoDB is leader-based per partition</strong> despite the name.</li>
</ul>
<p><strong>How to choose</strong>: use single-leader for most OLTP, where correctness and simplicity win. Use multi-leader when writes must be local in several regions or work offline. Use leaderless for workloads that must always accept writes and can live with eventual consistency. None of them raises write capacity beyond one node's. For that you partition the data (Chapter 6), and each partition is then replicated by one of these schemes.</p>`,
      followups: [
        "Which would you use for multi-region writes, and how would you handle conflicts?",
        "Where does consensus (Raft/Paxos) fit among these three?",
        "Does adding replicas let you handle more writes?",
      ],
      pitfalls: [
        "Saying multi-leader removes the need for conflict handling",
        "Claiming leaderless replication with quorums is strongly consistent",
        "Calling Amazon DynamoDB a Dynamo-style leaderless store",
        "Implying that replication scales writes",
      ],
    },
    {
      id: "q-replica-vs-backup",
      q: "Your team says 'we have three replicas, so we don't need backups'. What do you tell them?",
      diff: "easy",
      section: "why-replicate",
      a: `<p><strong>Replicas and backups protect against different failures.</strong> Replication protects against losing <em>machines</em>. If a node or datacenter dies, the data survives and the service stays up. It does nothing against <em>logical</em> damage, because the replication log faithfully ships every change, including the wrong ones.</p>
<ul>
<li>A bad <code>DELETE</code>, or an <code>UPDATE</code> without a <code>WHERE</code>, reaches every replica within milliseconds.</li>
<li>A buggy migration or application bug corrupts data on every copy at once.</li>
<li>An operator can run a destructive command on the wrong host. At GitLab in January 2017, an engineer trying to re-seed a replica deleted about 300 GB from the primary. Several backup methods didn't work. The team restored from an LVM snapshot about six hours old and lost roughly six hours of data.</li>
</ul>
<p>What they need instead:</p>
<ul>
<li><strong>Point-in-time recovery</strong>: take periodic base backups and continuously archive the WAL (write-ahead log) or binlog. Then you can restore to just before the mistake.</li>
<li>Backups stored in a <strong>separate failure domain</strong> (another account or region), and <strong>restores tested regularly</strong>. An untested backup is only a hope.</li>
<li>Optionally, add a <strong>delayed replica</strong> (PostgreSQL <code>recovery_min_apply_delay</code>, MySQL <code>SOURCE_DELAY</code>) that applies changes, say, an hour late. It gives fast recovery from recent mistakes, but it complements backups and doesn't replace them.</li>
</ul>
<p>Close by stating the targets the backup design must meet: the <strong>RPO</strong> (how much data you may lose) and the <strong>RTO</strong> (how long a restore may take).</p>`,
      followups: [
        "What is a delayed replica and when is it useful?",
        "How do you prove your backups work?",
        "What RPO does point-in-time recovery give you?",
      ],
      pitfalls: [
        "Treating replicas as backups",
        "Never testing restores",
        "Keeping backups in the same failure domain as the primary",
      ],
    },
    {
      id: "q-choose-replication",
      q: "Pick a replication approach for each: (a) a payments ledger, (b) a product catalog read by millions, (c) a collaborative whiteboard, (d) IoT sensor ingestion from many regions. Justify each.",
      diff: "medium",
      section: "why-replicate",
      a: `<p>Pick the approach that meets each workload's needs, then say what it costs you when something goes wrong.</p>
<ul>
<li><strong>(a) Payments ledger: single leader, majority or synchronous commit.</strong> Use a Raft-based store or quorum commit with PostgreSQL's <code>ANY 1</code> so every acknowledged write survives losing the leader. Send reads that must be current to the leader. Use a majority vote to elect the new leader and fence off the old one. Put idempotency keys on requests. Never use last write wins (LWW) here: it could silently drop a debit. Accept slower writes and expect them to pause during an election or on the minority side of a partition.</li>
<li><strong>(b) Product catalog: single leader plus many asynchronous read replicas</strong>, with caches or a CDN in front. A few seconds of stale data don't matter to shoppers. Only editors need read-your-writes: route their sessions to the leader or use log-position tokens. <em>Tolerate</em>: stale reads for a few seconds.</li>
<li><strong>(c) Collaborative whiteboard: multi-leader at the client level.</strong> Every client applies its own edits right away. Merge concurrent edits with CRDTs such as Yjs and Automerge, or use a server to order edits for operational transformation (OT). Figma's approach can work too: let the server pick a winner for each property using LWW. Two people rarely edit the same property of the same object at once. <em>Tolerate</em>: an occasionally overwritten property, and merge metadata.</li>
<li><strong>(d) IoT ingestion: leaderless, Dynamo-style</strong>, e.g. Cassandra with <code>LOCAL_ONE</code> or <code>LOCAL_QUORUM</code> writes in each region. Writes are always local and available. The data is append-only, with unique keys (sensor ID + timestamp), so LWW is harmless: no two writes ever target the same key. <em>Tolerate</em>: incomplete reads until repair catches up.</li>
</ul>
<p>There's no best scheme for every workload. Say which property matters and what you give up to get it. Anything that needs global uniqueness or compare-and-set, such as the ledger's leader election, still relies on consensus.</p>`,
      followups: [
        "Which of these needs a consensus system somewhere?",
        "Where would you accept stale reads?",
        "What breaks in (d) if sensors update a 'current value' key instead of appending?",
      ],
      pitfalls: [
        "Giving one-size-fits-all answers",
        "Choosing leaderless for the ledger because it is 'highly available'",
        "Ignoring that (d) is safe only because its keys are write-once",
      ],
    },

    // --- leaders-and-followers ---
    {
      id: "q02",
      q: "What's the tradeoff between synchronous and asynchronous replication?",
      diff: "easy",
      section: "leaders-and-followers",
      a: `<p>The question is <strong>when the leader tells the client "OK"</strong>.</p>
<ul>
<li><strong>Synchronous</strong>: the leader waits until a follower confirms it has the write. That follower is guaranteed to have an up-to-date copy, so losing the leader loses nothing. The costs: each write takes the leader's commit time plus a round trip to that follower, and if the follower is slow or dead, writes slow down or block. If you make <em>every</em> follower synchronous, any single node outage halts all writes.</li>
<li><strong>Asynchronous</strong>: the leader acknowledges once the write is durable locally. It's fast and the leader never blocks on followers, so it is very common, especially with many followers or remote ones. The cost: if the leader dies before shipping its latest writes, the client was told those writes were saved, but they are lost on failover.</li>
</ul>
<p><strong>Middle grounds</strong> (always say which one you mean):</p>
<ul>
<li><strong>Semi-sync, in the book's sense</strong>: one synchronous follower, and if it fails another is made synchronous, so every acknowledged write is on at least two nodes. PostgreSQL <code>synchronous_standby_names = 'FIRST 1 (s1, s2)'</code> behaves this way. PostgreSQL also <strong>never falls back</strong>: if no synchronous standby is available, commits wait.</li>
<li><strong>Quorum commit</strong>: wait for any k followers to confirm (PostgreSQL <code>ANY k</code>, Raft majorities, MongoDB <code>w:majority</code>). One slow follower doesn't hold up the write.</li>
<li><strong>Kafka <code>acks=all</code></strong> waits for <em>every</em> replica that is currently in sync (the ISR, or in-sync replica set). That is a dynamic synchronous set with a <code>min.insync.replicas</code> floor. A slow follower adds latency until it drops out of the ISR.</li>
<li><strong>MySQL semi-sync</strong> waits for an acknowledgement from any one replica. After <code>rpl_semi_sync_master_timeout</code> (10 s by default), it silently reverts to async. So it bounds latency, but it doesn't guarantee durability.</li>
</ul>
<p>A subtlety worth raising: in PostgreSQL, <code>synchronous_commit = on</code> means the standby has <em>flushed</em> the WAL to disk, not applied it. A read on that standby can still miss the write. Only <code>remote_apply</code> guarantees it is visible there.</p>`,
      followups: [
        "What happens when the synchronous follower dies?",
        "How does quorum commit (ANY n) help with a slow follower?",
        "Does synchronous replication make reads on the follower fresh?",
      ],
      pitfalls: [
        "'Synchronous replication means follower reads are always fresh'",
        "Assuming MySQL semi-sync guarantees durability (it falls back to async)",
        "Proposing that every follower be synchronous",
        "Forgetting that async replication can lose acknowledged writes",
      ],
    },
    {
      id: "q-kafka-isr",
      q: "A Kafka topic has replication factor 3, min.insync.replicas = 2, and producers use acks=all. What happens to writes when one broker fails? When two fail? What does enabling unclean leader election change?",
      diff: "medium",
      section: "leaders-and-followers",
      a: `<p>With one broker down, writes continue. With two down, acks=all writes are refused. If no in-sync replica is alive, unclean leader election can restore availability but lose committed records.</p>
<p><strong>Each partition uses single-leader replication.</strong> Producers write to the partition leader and followers fetch from it. The <strong>in-sync replica set (ISR)</strong> holds the replicas that have kept up with the leader recently. With <code>acks=all</code>, the leader acknowledges a record once <em>every current ISR member</em> has it. That is a dynamic synchronous set, not a fixed majority.</p>
<ul>
<li><strong>One broker down</strong>: it drops out of the ISR, so the ISR has 2 members. That still meets <code>min.insync.replicas</code>, so writes continue. If the broker was the leader, the controller elects a new leader from the ISR. Every acknowledged record survives, because every ISR member had it.</li>
<li><strong>Two brokers down</strong>: the ISR has 1 member, which is below 2, so <code>acks=all</code> producers get <code>NotEnoughReplicas</code> errors. The partition stops accepting durable writes. That is consistency chosen over availability. Consumers can still read records that were already committed.</li>
<li><strong>Unclean leader election</strong> (<code>unclean.leader.election.enable</code>, false by default since 0.11) lets an out-of-sync replica become leader when no ISR member is alive. Availability comes back. But committed records that replica lacked are lost, and the old leader truncates them when it returns.</li>
</ul>
<p>With <code>acks=all</code>, the set of replicas that must confirm a write can change. <code>min.insync.replicas</code> sets the minimum size of that set. That minimum bounds durability, not the replication factor. With <code>acks=1</code>, replication is asynchronous and failover can lose writes.</p>
<p>Kafka 3.0 made <code>acks=all</code> the producer default. KRaft (a Raft quorum) replaced ZooKeeper for cluster metadata, but partition data still replicates through the ISR protocol.</p>`,
      followups: [
        "Why is min.insync.replicas equal to the replication factor a bad idea?",
        "What does acks=1 risk on leader failover?",
        "What does a consumer see during a leader change (high watermark)?",
      ],
      pitfalls: [
        "'acks=all means all three replicas' (it means all current ISR members, which can shrink to one)",
        "Using acks=all with min.insync.replicas = 1 and assuming durability",
        "Calling the ISR a majority quorum",
      ],
    },

    // --- node-outages ---
    {
      id: "q07",
      q: "What is split brain and how do you prevent it?",
      diff: "hard",
      section: "node-outages",
      a: `<p><strong>Split brain</strong> means two nodes both believe they are the leader and both accept writes. Single-leader replication has no rule for merging two diverging histories, so the result is lost or corrupted data. It happens because failure detection relies on timeouts. A leader that is paused (by garbage collection or a VM migration) or cut off by a partition looks dead, so a follower is promoted. Then the old leader wakes up, or the partition heals, and it is still accepting writes.</p>
<p>Prevention works in layers:</p>
<ul>
<li><strong>Majority-based election</strong>: use Raft, Paxos or Zab, or an external coordinator such as etcd, Consul or ZooKeeper (Patroni uses one of these). A candidate needs votes from a majority. Two majorities always overlap, so there is at most one leader per term or epoch.</li>
<li><strong>Fencing the deposed leader</strong>: election prevents two leaders in the <em>same</em> term. But an old leader can keep acting on a stale belief until it learns otherwise. Two tools help. With <strong>leases</strong>, the leader stops serving when its lease expires, which assumes clocks drift only a bounded amount. With <strong>fencing tokens</strong>, each grant of leadership carries a number that only goes up, and storage rejects any write that carries an older number (Chapter 8).</li>
<li><strong>STONITH</strong> ("shoot the other node in the head"): power off or isolate the old leader before promoting a new one. It is crude, and if poorly designed it can shut down both nodes.</li>
<li><strong>Demote on return</strong>: the old leader must rejoin as a follower, with its unreplicated tail discarded or reconciled (MongoDB rollback files, PostgreSQL <code>pg_rewind</code>).</li>
</ul>
<p>Two real examples. Before version 7.0, Elasticsearch required <code>discovery.zen.minimum_master_nodes</code> to be set to a majority. Misconfiguring it allowed two masters. Version 7.0 manages that quorum automatically.</p>
<p>In GitHub's October 2018 incident, a 43-second partition led Orchestrator to promote West Coast primaries while the East Coast held writes the West lacked. GitHub chose 24 hours 11 minutes of degraded service to reconcile the data rather than discard it.</p>`,
      followups: [
        "How do fencing tokens work, and who checks them?",
        "Why doesn't majority election alone stop an old leader from writing?",
        "What should happen to the old leader's unreplicated writes?",
      ],
      pitfalls: [
        "Relying on timeouts alone and assuming a slow leader is a dead leader",
        "Thinking consensus removes the need for fencing",
        "Running a two-node cluster with no tiebreaker",
        "Forgetting about the old leader when it comes back",
      ],
    },
    {
      id: "q-failover-data-loss",
      q: "Your asynchronously replicated primary database crashes at peak traffic. Walk through automatic failover, what can go wrong, and how you would bound data loss.",
      diff: "hard",
      section: "node-outages",
      a: `<p>Detect the failure, elect a new leader and send clients to it. Async replication can lose acknowledged writes. Limit that risk with semi-sync, quorum or majority commit, and refuse to promote a replica that's too far behind.</p>
<p><strong>The steps</strong>:</p>
<ul>
<li><strong>Detect</strong>: the primary misses heartbeats past a timeout. A timeout can't tell dead from slow or partitioned, and at peak traffic "slow" is plausible.</li>
<li><strong>Elect</strong>: choose the most up-to-date replica, ideally by majority vote. That can be Raft-based replication, or a coordination store such as etcd, Consul or ZooKeeper, which is how Patroni elects.</li>
<li><strong>Reconfigure</strong>: repoint clients (DNS, proxy, service discovery), and make sure the old primary is demoted and fenced so it can't keep accepting writes.</li>
</ul>
<p><strong>What can go wrong</strong>:</p>
<ul>
<li><strong>Lost acknowledged writes</strong>: the database loses writes the old primary committed but didn't send to a replica. That means you can't promise an RPO of zero. Picking the most up-to-date replica reduces how much you lose, but it can't prevent the loss.</li>
<li><strong>External systems disagree</strong>: caches, search indexes and other services saw those writes or IDs. In GitHub's 2012 incident, a promoted, lagging follower reissued auto-increment keys that were also used in Redis, and private data was shown to the wrong users.</li>
<li><strong>Split brain</strong> if the old primary keeps serving. Prevent it with STONITH, fencing tokens or epochs.</li>
<li><strong>False positives</strong>: a load spike can trigger a needless failover, which adds reconnection and resync load to an already struggling cluster.</li>
<li><strong>Cascading load</strong>: the new primary, now with one fewer replica, absorbs all writes plus catch-up traffic.</li>
</ul>
<p><strong>Bounding the loss</strong>:</p>
<ul>
<li>Use semi-sync or quorum commit: PostgreSQL <code>synchronous_standby_names = 'ANY 1 (...)'</code>, or MySQL lossless semi-sync (<code>AFTER_SYNC</code>). Note that MySQL falls back to async after its timeout.</li>
<li>Use majority-commit replication: Raft-based databases, MongoDB <code>w:majority</code>. Majority-acknowledged writes survive any single failover.</li>
<li>In Kafka, <code>acks=all</code> is not a majority quorum. It waits for every <em>current</em> in-sync replica, a dynamic synchronous set. Set <code>min.insync.replicas</code> to at least 2, because that floor is what actually bounds durability. Keep unclean leader election off. Then an acknowledged record survives losing its leader.</li>
<li>Refuse to promote a replica lagging beyond a threshold (Patroni <code>maximum_lag_on_failover</code>). This trades availability for durability.</li>
<li>Keep the old primary's WAL or binlog so its tail can be recovered or reconciled, and use <code>pg_rewind</code> to rejoin it as a follower.</li>
</ul>
<p>State both recovery targets. The <strong>RPO</strong>, how much data you can afford to lose, can be zero only with synchronous or majority commit. For the <strong>RTO</strong>, how long recovery can take, budget for the detection timeout, leader election and client reconnection.</p>`,
      followups: [
        "What does MySQL do when the semi-sync replica stops acknowledging?",
        "How does Raft guarantee committed writes survive a leader change?",
        "Would you automate failover across regions?",
        "How do you make the old primary safe when it comes back?",
      ],
      pitfalls: [
        "Claiming async failover is lossless if you pick the most up-to-date replica",
        "Assuming a shorter timeout is always better",
        "Ignoring the old leader when it returns",
        "Forgetting caches, search indexes and other systems keyed by database IDs",
      ],
    },
    {
      id: "q-add-follower",
      q: "How do you add a new replica to a busy production database without downtime?",
      diff: "easy",
      section: "node-outages",
      a: `<p>The key is a <strong>snapshot tied to an exact log position</strong>, followed by streaming everything after that position.</p>
<ul>
<li><strong>Snapshot without locking</strong>: use pg_basebackup (PostgreSQL), Percona XtraBackup, the MySQL 8.0.17+ CLONE plugin, or MongoDB initial sync. Record the exact log position that matches the snapshot: an LSN, binlog coordinates or a GTID set.</li>
<li><strong>Restore</strong> it on the new node.</li>
<li><strong>Start replication from that position</strong>. The follower requests every change since the snapshot and applies the backlog until its lag is near zero.</li>
<li><strong>Only then add it to the read pool</strong>. Serving reads earlier hands users very stale data.</li>
</ul>
<p>What makes or breaks it:</p>
<ul>
<li><strong>Log retention</strong>: the leader must keep its log from the snapshot position onward. The tools for this are replication slots, <code>wal_keep_size</code>, binlog retention, or an oplog window that is large enough. GitLab's 2017 outage started when the WAL a lagging replica needed had already been removed, forcing a full re-seed. Slots have their own risk: a replica that disappears pins WAL until the primary's disk fills.</li>
<li><strong>Protecting the leader</strong>: throttle the copy, or take it from an existing replica, so the backup's I/O doesn't hurt production.</li>
</ul>`,
      followups: [
        "What if the snapshot takes longer than the leader keeps its log?",
        "Why can't you just copy the data directory of a running server?",
        "How can a replication slot hurt the primary?",
      ],
      pitfalls: [
        "Copying data files from a live server without a consistent snapshot",
        "Locking the leader for the duration of the copy",
        "Serving reads from the new replica before it has caught up",
      ],
    },

    // --- replication-logs ---
    {
      id: "q-replication-log-format",
      q: "Compare statement-based, WAL-shipping and logical (row-based) replication. Which would you pick for a new system that also feeds a data warehouse, and why?",
      diff: "medium",
      section: "replication-logs",
      a: `<p>Pick logical (row-based) replication: the same stream can update replicas and feed the warehouse.</p>
<ul>
<li><strong>Statement-based</strong>: send the SQL itself. It's compact and easy to read, but running the same SQL twice can give different results. The book gives NOW() and RAND() as examples. MySQL logs the statement's timestamp to replay NOW() correctly.<br><br><code>UUID()</code>, <code>SYSDATE()</code> and <code>UPDATE … LIMIT</code> without ORDER BY are still unsafe. Statements that depend on existing data or auto-increment must run in exactly the same order everywhere. Triggers and user-defined functions, or UDFs, can also have side effects.<br><br>One workaround is for the leader to substitute fixed values. MySQL moved away from statement-based replication: ROW has been the default since 5.7.7. MIXED switches to row format for unsafe statements. VoltDB uses statement-based replication safely because it requires deterministic transactions.</li>
<li><strong>WAL shipping (physical)</strong>: send the write-ahead log, the engine's own record of byte changes to disk pages. Replay is exact and the log already exists, but it's tied to the storage format. PostgreSQL streaming replication needs the same major version. Upgrades therefore need downtime or another method. Other systems can't read the log, and sending it can use a lot of bandwidth. Uber's 2016 post cited both problems.</li>
<li><strong>Logical (row-based)</strong>: send changes for each row, followed by a commit record. An insert carries the new values. A delete carries the deleted row's key, and an update carries the key and new values. Different versions or engines can replicate, and outside systems can read the log. A bulk update produces one record per row. Tables need primary keys or full row images. You also need to handle schema changes separately because PostgreSQL logical replication doesn't replicate DDL.</li>
</ul>
<p><strong>Why pick logical</strong>: the same stream that keeps replicas current is also the <strong>change data capture</strong> feed for the warehouse, caches and search. Debezium reads the MySQL binlog and PostgreSQL logical decoding for this (Chapter 11). Logical replication also enables near-zero-downtime major-version upgrades. Plan for how the schema of the change stream will evolve (Chapter 4).</p>`,
      followups: [
        "Why does an UPDATE ... LIMIT without ORDER BY break statement-based replication?",
        "How does PostgreSQL let you upgrade major versions with minimal downtime?",
        "What happens to a logical replica when a table has no primary key?",
      ],
      pitfalls: [
        "Saying the WAL contains SQL",
        "Claiming statement-based replication is obsolete everywhere (VoltDB and MySQL MIXED still use it)",
        "Ignoring schema evolution of the change stream (Chapter 4)",
      ],
    },

    // --- replication-lag ---
    {
      id: "q03",
      q: "Explain read-your-writes consistency and how to implement it.",
      diff: "medium",
      section: "replication-lag",
      a: `<p><strong>Read-your-writes</strong> (also called read-after-write) consistency means that after users submit a write, their own later reads reflect it. It promises nothing about other users' writes. Without it, a user posts a comment and the page reloads from an asynchronous follower that hasn't applied the comment yet. The comment looks lost, so users resubmit it or file bugs.</p>
<p><strong>Implementation options</strong>:</p>
<ul>
<li><strong>Read what the user can modify from the leader</strong>: your own profile comes from the leader, everyone else's from followers. This works when the data a user can edit is a small, known set.</li>
<li><strong>Time window</strong>: for a while after the user's last write, route that user's reads to the leader. Make the window longer than p99 lag (the 99th percentile of replication lag). Also take replicas that lag beyond the window out of the read pool. Rails 6's automatic role switching works this way, and its example uses 2 s.</li>
<li><strong>Log-position tokens</strong>: after the user's write, remember the leader's log position (LSN/GTID). Serve the read only from a replica that has replayed past that position. If none has, wait briefly, try another replica, or fall back to the leader. Prefer log positions to wall-clock timestamps, which depend on synchronized clocks. MongoDB causal sessions and Cosmos DB session tokens use this approach, and MediaWiki's ChronologyProtector does something similar.</li>
<li><strong>At the database level</strong>: PostgreSQL <code>synchronous_commit = remote_apply</code> makes reads on a synchronous standby include the write, at the cost of write latency.</li>
</ul>
<p><strong>Multi-datacenter and cross-device</strong>: any read that must go to the leader has to be routed to the leader's datacenter. If the user writes on a phone and reads on a laptop, a per-device cookie can't help. Store the last-write position server-side per user, and route all of a user's devices to the same region.</p>`,
      followups: [
        "How do you handle cross-device read-your-writes?",
        "How long should the leader-read window be, and what if lag exceeds it?",
        "How does this interact with a cache in front of the database?",
      ],
      pitfalls: [
        "Routing every read to the leader, which defeats read scaling",
        "Using wall-clock timestamps without considering clock skew",
        "Forgetting the user's second device",
        "Confusing it with monotonic reads",
      ],
    },
    {
      id: "q04",
      q: "What is monotonic reads, and how does it differ from read-your-writes?",
      diff: "medium",
      section: "replication-lag",
      a: `<p><strong>Monotonic reads</strong> means that once users have seen data as of some point, they never later see an older state. The classic failure: a user refreshes twice. The first read hits a follower that already has a new comment. The second hits a follower that lags more, and the comment vanishes.</p>
<p><strong>Fix</strong>: always route a user's reads to the same replica, for example by a hash of the user ID, instead of choosing at random. If that replica fails, reroute to another and accept a possible jump.</p>
<p><strong>How it differs from read-your-writes</strong>: they are <strong>independent session guarantees</strong>, not stronger and weaker versions of each other.</p>
<ul>
<li>A user pinned to a lagging follower has monotonic reads but may not see a comment they just posted. <strong>Pinning gives monotonic reads, not fresh reads.</strong></li>
<li>Take a read-your-writes rule like "leader for 60 s after a write". Reads that bounce between followers after that can still make other people's data appear and disappear.</li>
</ul>
<p>Where it sits: weaker than strong consistency, stronger than eventual consistency. Products often provide both under the name "session" consistency (MongoDB causal sessions, Cosmos DB's Session level). The idea follows Terry et al.'s 1994 session guarantees.</p>`,
      followups: [
        "What happens to monotonic reads when the pinned replica fails?",
        "How would you provide both monotonic reads and read-your-writes at once?",
        "Does pinning by user ID cause load imbalance?",
      ],
      pitfalls: [
        "Calling monotonic reads a weaker form of read-your-writes",
        "Assuming sticky routing also gives fresh reads",
        "Forgetting to handle failure of the pinned replica",
      ],
    },
    {
      id: "q05",
      q: "What is a consistent-prefix read?",
      diff: "medium",
      section: "replication-lag",
      a: `<p><strong>Consistent prefix reads</strong>: if writes happen in a certain order, every reader sees them in that order. A reader may be behind and see only a prefix, but never a later write without the earlier writes it depends on.</p>
<p>Kleppmann illustrates it with a <em>fictional</em> exchange. Mr. Poons asks Mrs. Cake how far into the future she can see, and she replies that it's usually about ten seconds. If the question and the answer are stored on different partitions, and the answer's partition replicates faster, an observer sees the answer before the question. It looks as if she replied before being asked.</p>
<p><strong>Why it happens</strong>: this is mainly a <strong>partitioned-database</strong> problem. Within a single log applied in order, every follower holds a prefix of the leader's log, so you get consistent prefix for free. Across partitions there is no global order, because each partition replicates independently.</p>
<p><strong>Fixes</strong>:</p>
<ul>
<li>Write causally related data to the <strong>same partition</strong>, for example keying all messages of a conversation by conversation ID. Kafka is the textbook case: ordering is guaranteed only within a partition, so related events must share a key.</li>
<li><strong>Track causal dependencies</strong> explicitly (happens-before, version vectors, causal consistency in Chapter 9).</li>
<li>Use a store with a global commit order or cross-partition transactions, paying for coordination.</li>
</ul>`,
      followups: [
        "How would you guarantee it across partitions?",
        "Why does an unpartitioned single-leader database get this for free?",
        "How does this relate to causal consistency?",
      ],
      pitfalls: [
        "Describing the Poons/Cake dialogue as a real incident",
        "Assuming per-partition order implies a global order",
        "Proposing wall-clock timestamps to order events across partitions",
      ],
    },
    {
      id: "q-design-read-your-writes",
      q: "Users of your social app say profile edits 'disappear' right after saving. You have one leader in us-east and read replicas in three regions. Diagnose it and design a fix that also works when a user edits on their phone and checks on their laptop.",
      diff: "medium",
      section: "replication-lag",
      a: `<p><strong>Diagnosis</strong>: the write goes to the leader in us-east, but the next read is served by an asynchronous replica, often in another region, that hasn't applied it yet. This is a <strong>read-your-writes violation caused by replication lag</strong>. It gets worse under load, when lag spikes from milliseconds to seconds. Confirm it by correlating the complaints with replica lag metrics.</p>
<p><strong>Fix options</strong>, roughly in order of preference:</p>
<ul>
<li><strong>Own data from the leader</strong>: a user's own profile is read from the leader (in us-east), and everyone else's from local replicas. This is cheap, because users view their own profile far less often than they view other people's.</li>
<li><strong>Time window</strong>: after a user writes, route that user's reads to the leader for longer than p99 lag. Rails 6's example uses 2 s. Also pull replicas that lag beyond the window out of rotation, so the window can't be exceeded silently.</li>
<li><strong>Position tokens</strong>: after the write, capture the leader's log position (LSN/GTID) and carry it with the user. Serve reads only from a replica whose replay position has reached that point. If none has, wait briefly or fall back to the leader. This is the most precise option, and it keeps most reads local. MongoDB causal sessions and Cosmos DB session tokens work this way.</li>
</ul>
<p><strong>Cross-device</strong>: a token in the phone's cookie doesn't help the laptop. Store the last-write position <strong>per user ID</strong> in a fast central store (or alongside the session data), and check it on every read. Alternatively, route all of a user's devices to the same region and treat that region's reads as leader-routed for the window.</p>
<p><strong>Related real-world designs</strong>: Facebook's memcache uses remote markers, which are set per key and per region. A cache miss for a recently written key is sent to the master region. MediaWiki's ChronologyProtector waits for a replica that has reached the user's write position. Finally, monitor replication lag and alert on it, because every one of these designs assumes lag is usually bounded.</p>`,
      followups: [
        "How do you choose the time window, and what happens when lag exceeds it?",
        "What if the replica that should catch up is stuck?",
        "How would you also provide monotonic reads?",
        "What changes if the system becomes multi-leader across regions?",
      ],
      pitfalls: [
        "'Just make replication synchronous' (kills write latency and availability across regions)",
        "Using wall-clock timestamps without considering clock skew",
        "Forgetting the second device",
        "Routing all reads to the leader, which defeats read scaling",
      ],
    },
    {
      id: "q-monitor-replication-lag",
      q: "How would you measure and alert on replication lag? What is different in a leaderless database?",
      diff: "medium",
      section: "replication-lag",
      a: `<p><strong>Leader-based</strong>: lag is the leader's log position minus the follower's applied position, in bytes, or the age of the last applied commit, in time.</p>
<ul>
<li><strong>PostgreSQL</strong>: on the primary, <code>pg_stat_replication</code> shows sent, write, flush and replay LSNs. Since v10 it also shows <code>write_lag</code>, <code>flush_lag</code> and <code>replay_lag</code>. On a standby, use <code>pg_last_wal_replay_lsn()</code> and <code>pg_last_xact_replay_timestamp()</code>. Bytes and seconds can tell different stories. If the primary is idle, the last replayed commit gets older even though no writes are waiting. A burst of large writes can push byte lag up fast.</li>
<li><strong>MySQL</strong>: <code>Seconds_Behind_Source</code> uses event timestamps. Before 8.0.22 it was called <code>Seconds_Behind_Master</code>. MySQL documents some misleading readings: 0 when the receiver (I/O) thread is behind, and NULL when replication has stopped. For a more reliable measure, write a timestamp to a <strong>heartbeat table</strong> on the leader every second. Then measure its age on each replica. That's how pt-heartbeat works.</li>
</ul>
<p><strong>Alerting and routing</strong>: alert when lag gets too high <em>and</em> when replication stops. Use separate alerts because a stopped replica may report no lag at all. Use lag to route reads, too. The book suggests dropping followers from the load balancer's read pool if they're more than about a minute behind.</p>
<p><strong>Leaderless</strong>: there is no single write order, so there is no position to subtract. Watch instead:</p>
<ul>
<li>pending hints and the hinted-handoff backlog</li>
<li>read-repair rates (digest mismatches) and whether repair runs complete</li>
<li>a probabilistic staleness estimate, as in PBS (probabilistically bounded staleness; Bailis et al.)</li>
</ul>
<p>If a store relies on read repair alone, with no anti-entropy, the staleness of rarely read keys is unbounded.</p>`,
      followups: [
        "Why can bytes-behind and seconds-behind disagree?",
        "What should the load balancer do when a replica exceeds the lag bound?",
        "How does a heartbeat table behave across a failover?",
      ],
      pitfalls: [
        "Treating Seconds_Behind_Master as ground truth",
        "Alerting on high lag but not on replication having stopped",
        "Assuming a leaderless store has a follower-style lag metric",
      ],
    },

    // --- multi-leader ---
    {
      id: "q-multi-leader-topology",
      q: "You run multi-leader replication across three regions. Compare circular, star and all-to-all topologies: what happens when one region fails, and why can an update arrive before the insert it modifies?",
      diff: "medium",
      section: "multi-leader",
      a: `<p>A ring can break if any node fails; a star can break if its root fails. All-to-all keeps the remaining leaders connected, but writes can overtake each other. With more than two leaders, every write needs a route:</p>
<ul>
<li><strong>Circular</strong>: each leader forwards to the next. <strong>Star</strong>: a root forwards to everyone else. In both, a write passes through intermediate nodes. So it carries the <strong>IDs of the nodes it has visited</strong>, and a node ignores any write already tagged with its own ID. Otherwise a write would loop forever (MySQL uses server IDs for this). The weakness of both is a single point of failure. If one node in the ring, or the root of the star, fails, replication between the others stops until someone reconfigures the topology, often by hand.</li>
<li><strong>All-to-all</strong>: every leader sends to every other. One failure doesn't block anyone else, so this is more fault tolerant. But links have different speeds, so messages can <strong>overtake</strong> each other. Say a client inserts row 7 on leader A. Another client sees it and updates row 7 on leader C. Leader B receives C's update before A's insert, so it is asked to update a row that doesn't exist yet.</li>
</ul>
<p><strong>Why timestamps don't fix the ordering</strong>: clocks on different leaders aren't synchronized closely enough (Chapter 8), so a causally later write can carry an earlier timestamp. The fix is causal metadata, such as <strong>version vectors</strong>, that says directly "this update depends on that insert". B can then buffer the update until the insert arrives. This is the same causality problem as consistent prefix reads.</p>
<p>Practical advice: implementations vary a lot. The book notes that at the time BDR did not provide causal ordering and Tungsten did not detect conflicts. Read the docs and test with induced partitions and delays. Spanner and CockroachDB accept writes in every region, but route each write to one consensus leader. There's no asynchronous reconciliation, and writes don't overtake each other.</p>`,
      followups: [
        "How do you prevent a write from looping forever in a ring?",
        "Why not just order writes by timestamp?",
        "Is CockroachDB with writes in every region multi-leader?",
      ],
      pitfalls: [
        "Assuming every topology preserves causal order",
        "Ignoring that circular and star topologies have single points of failure",
        "Calling consensus-based multi-region databases multi-leader",
      ],
    },

    // --- write-conflicts ---
    {
      id: "q-conflict-resolution",
      q: "In a multi-leader system, what are the ways to handle write conflicts? Compare them, and name the conflicts that no per-record rule can catch.",
      diff: "medium",
      section: "write-conflicts",
      a: `<p>Short answer: avoid conflicts where you can. Otherwise converge on one value with a deterministic rule, run custom code, or use data that merges itself. No per-record rule catches conflicts that span several rows.</p>
<p>With one leader, a second write to the same record waits or fails while the user is still there to retry. With several leaders, both writes succeed locally. The leaders spot the conflict later, when the user isn't there to ask. If you wait for every leader before saying OK, you can catch the conflict right away. But then writes no longer finish locally, which was the point of using several leaders.</p>
<ul>
<li><strong>Avoid it.</strong> Send every write for a record to one home leader, such as the user's home region. This is the simplest and most recommended approach. It breaks whenever a record's home has to change, for example when a datacenter fails or a user moves, so you still need a fallback rule.</li>
<li><strong>Converge with a deterministic rule</strong>, so every replica ends with the same value:
<ul>
<li><em>Last write wins</em> (highest timestamp or unique ID): popular and simple, but it silently discards every other acknowledged write, and clock skew can let an older write win.</li>
<li><em>Highest replica ID wins</em>: equally deterministic, equally lossy, and always favors the same side.</li>
<li><em>Merge the values</em> (union a set, or concatenate titles to "B/C"): nothing is lost, but the result may be something no user wrote.</li>
<li><em>Record the conflict</em>: keep every version in an explicit structure and resolve it later.</li>
</ul></li>
<li><strong>Run custom code.</strong> <em>On write</em>: the database calls your handler as soon as replication reveals a conflict (Bucardo lets you write it in Perl). It runs in the background, so it must be quick and cannot ask anyone. <em>On read</em>: the database keeps all versions and returns them together. The application or the user merges them and writes the result back (CouchDB). Either way, resolution is per row or per document, not per transaction.</li>
<li><strong>Use data that merges itself.</strong> CRDTs work for counters, sets and maps, as in Riak data types and Redis Enterprise Active-Active. Another option is a mergeable persistent data structure with a Git-style three-way merge. For text, Google Docs and Etherpad use operational transformation.</li>
</ul>
<p>A per-record check misses rules that span more than one row. Say two regions each book Room 3 for 10:00 in a new row. Neither row was written twice, but the room is double-booked. Unique usernames can break the same way. Enforce those rules in one place: use a single leader, a consensus-backed service or a serializable transaction. Chapter 7 calls the double-booking anomaly write skew.</p>
<p><strong>Close with a policy.</strong> Avoid conflicts by default. Use LWW only where losing a concurrent write is harmless, and CRDTs or merges for sets and counters. Show conflicts to people for documents, and give invariants a single authority.</p>`,
      followups: [
        "Why not detect conflicts synchronously?",
        "When is last write wins acceptable?",
        "How would you stop a meeting room from being double-booked across regions?",
      ],
      pitfalls: [
        "Relying on conflict avoidance alone and forgetting that a record's home can change",
        "Presenting last write wins as resolution without saying it discards acknowledged writes",
        "Expecting per-row resolution to catch double bookings or duplicate usernames",
        "Assuming an on-write handler can ask the user",
      ],
    },
    {
      id: "q-active-active-design",
      q: "Design a multi-region active-active store for user profiles and shopping carts. How do you handle write conflicts, deletes and uniqueness constraints?",
      diff: "hard",
      section: "write-conflicts",
      a: `<p><strong>Why active-active</strong>: you get local write latency in every region, and you survive a region outage without a cross-region failover. The price is that concurrent writes in different regions will conflict, so every data type needs an explicit plan.</p>
<p><strong>1. Avoid conflicts first.</strong> Give each user a <strong>home region</strong> that handles their writes, so most of a user's data behaves as single-leader. This breaks when a region fails over or a user travels, so you still need a resolution rule as a fallback.</p>
<p><strong>2. Profiles: resolve conflicts per field.</strong> That way, concurrent edits to different fields both survive. Use last write wins (LWW) for fields like an avatar or bio if you can live with the odd lost edit. Use server timestamps or hybrid logical clocks, and account for clock skew as described in Chapter 8. For email, payout details or other important fields, detect conflicts and show them instead of picking a winner silently.</p>
<p><strong>3. Carts: never LWW the whole cart.</strong> Either keep version vectors with siblings and merge them in the application, or model the cart as an <strong>OR-Set CRDT</strong>. In an OR-Set, concurrent adds survive and a remove deletes only the add-tags it observed. Deletes need <strong>tombstones</strong> (deletion markers, or the OR-Set's removed-tag metadata). Without them, a union merge resurrects removed items. Plan garbage collection for that metadata.</p>
<p><strong>4. Uniqueness can't be enforced by async multi-leader.</strong> Two regions can each accept "username = alice". Route such writes to a single authority (one region, or a consensus-backed service or global transaction), and accept the cross-region latency for that rare operation.</p>
<p><strong>Real systems to cite</strong>: DynamoDB global tables use LWW in the multi-Region eventually consistent mode. Cosmos DB multi-region writes use LWW by default, or a custom merge procedure. Redis Enterprise Active-Active uses CRDTs.</p>
<p><strong>Operating it</strong>: count and log conflicts, test with induced partitions and clock skew, and define the RPO for losing a region (writes not yet replicated out of it).</p>`,
      followups: [
        "How do you handle a username claimed in two regions at once?",
        "What happens to carts during a long inter-region partition?",
        "How do you test conflict handling before production?",
      ],
      pitfalls: [
        "Using wall-clock LWW for everything and calling it solved",
        "Assuming conflicts are rare enough to ignore",
        "Forgetting deletes and tombstones",
        "Promising strong consistency across regions with async replication",
      ],
    },

    // --- leaderless-quorums ---
    {
      id: "q06",
      q: "Walk through the quorum math w + r > n.",
      diff: "hard",
      section: "leaderless-quorums",
      a: `<p><strong>Setup</strong>: each key has <strong>n</strong> replicas. That n is per key (partitioning decides where the replicas sit), not the cluster size. In the Dynamo model, requests go to all n replicas in parallel. A write succeeds after <strong>w</strong> acknowledgements. A read waits for <strong>r</strong> responses and keeps the value with the newest version.</p>
<p><strong>Why w + r &gt; n works</strong>: the w nodes that took the write and the r nodes that answered the read are both picked from the same n nodes. If w + r &gt; n, the two groups can't be disjoint (pigeonhole principle). So at least one reply carries the latest successful write.</p>
<p><strong>Example</strong>: n = 3, w = 2, r = 2. A write lands on A and B while C is down. A later read hears from B and C. B has the new version and C the old one, so the client keeps B's value and read-repairs C.</p>
<p><strong>Tuning</strong>:</p>
<ul>
<li>Writes tolerate n − w unavailable nodes. Reads tolerate n − r.</li>
<li>n = 3, w = r = 2 tolerates one down node for both (the Dynamo paper's common configuration). n = 5, w = r = 3 tolerates two.</li>
<li>w = n, r = 1: cheap reads, but <strong>any single node down makes writes fail</strong>. It is not "zero staleness" either. A read concurrent with an in-flight write can return either value, and a partially failed write stays on the replicas that accepted it.</li>
<li>w + r ≤ n (e.g., Cassandra ONE/ONE): lowest latency and highest availability, with stale reads likely. A legitimate choice when staleness is acceptable.</li>
</ul>
<p><strong>Caveats</strong>: a sloppy quorum can still return stale data. So can concurrent writes resolved by LWW, or a read taken while a write is in progress. A failed write that isn't rolled back or a node restored from a stale copy can also break the guarantee. <strong>Quorums are not linearizable.</strong> Cassandra repairs data synchronously on QUORUM reads, but LWW can still break linearizability when writes are concurrent. A linearizable compare-and-set needs consensus, as in Cassandra's Paxos-based lightweight transactions.</p>`,
      followups: [
        "Pick w and r for n = 5 to tolerate two failures for both reads and writes.",
        "Why isn't w + r > n linearizable?",
        "Why doesn't Cassandra literally read full data from all n replicas?",
      ],
      pitfalls: [
        "Saying w + r > n means strong consistency or linearizability",
        "Treating n as the cluster size",
        "Claiming w = n, r = 1 gives zero staleness",
        "Forgetting that the client must pick the newest version among the r replies",
      ],
    },
    {
      id: "q-anti-entropy-merkle",
      q: "In a leaderless store, how do replicas that missed writes get fixed? Compare read repair and anti-entropy, and explain why Merkle trees are used.",
      diff: "medium",
      section: "leaderless-quorums",
      a: `<p>There is no leader log to replay, so three mechanisms work together:</p>
<ul>
<li><strong>Read repair</strong>: when a read sees replies that disagree, the newest value is written back to the stale responders. It is cheap and happens as a side effect of reading. But it only fixes keys that are read, and only on the replicas that answered. Cassandra repairs mismatches synchronously on reads above ONE. Its probabilistic background read-repair options were removed in 4.0.</li>
<li><strong>Hinted handoff</strong>: short-term catch-up for writes a node missed while it was down. It is bounded, for example by Cassandra's <code>max_hint_window</code> (3 hours by default).</li>
<li><strong>Anti-entropy</strong>: a background process compares replicas and copies missing data. Unlike a replication log, it applies changes in no particular order and possibly with a long delay.</li>
</ul>
<p><strong>Why Merkle trees</strong>: comparing every key would mean sending the whole dataset. Dynamo and Cassandra's <code>nodetool repair</code> instead build a <strong>hash tree over key ranges</strong>. Each leaf hashes a small range of keys, and each parent hashes its children. Replicas compare their root hashes first. If they match, there's nothing more to send. If they don't, replicas follow only the branches whose hashes differ. Two copies with mostly the same data send a few hashes, then only the ranges that differ.</p>
<p>Without anti-entropy, a key that's rarely read can stay on too few replicas indefinitely. Voldemort had no anti-entropy when the book was written. Repair must finish before replicas remove their deletion markers, or tombstones. In Cassandra the grace period is <code>gc_grace_seconds</code>, 10 days by default. If the other copies have removed their markers, a replica that missed a delete can bring the old data back.</p>`,
      followups: [
        "What happens if repair is not run within gc_grace_seconds?",
        "Why not just compare every key?",
        "Why doesn't anti-entropy preserve write order, and does it matter?",
      ],
      pitfalls: [
        "'Read repair alone keeps every replica fresh'",
        "Forgetting that deleted data can come back",
        "Assuming anti-entropy applies writes in order like a replication log",
      ],
    },

    // --- quorum-limits ---
    {
      id: "q-quorum-stale-reads",
      q: "With n = 3, w = 2, r = 2, describe at least three ways a client can still read stale data or observe values going backwards. How would you get stronger guarantees?",
      diff: "hard",
      section: "quorum-limits",
      a: `<p>The overlap argument holds only if both quorums come from the same n home nodes and every write is all-or-nothing. Ordinary events break that:</p>
<ul>
<li><strong>Sloppy quorum</strong>: during a partition, the write was acknowledged by stand-in nodes outside the home set. The read quorum (home nodes) doesn't intersect it until hinted handoff runs.</li>
<li><strong>Concurrent writes resolved by LWW</strong>: one acknowledged write is silently dropped, and with clock skew even a <em>later</em> write can lose.</li>
<li><strong>Write concurrent with reads</strong>: replica A already has the new value, B and C don't yet. Reader 1 hears from A and B and returns the new value. Reader 2 starts <em>after</em> reader 1 finished, hears from B and C, and returns the old one. Values went backwards even though w + r &gt; n. This is the classic proof that quorums are not linearizable.</li>
<li><strong>Partially failed write</strong>: only one replica accepted it (say the others had full disks), so the client was told it failed. It isn't rolled back, and later reads may or may not return it.</li>
<li><strong>Restored from a stale copy</strong>: a replica holding the new value dies and is rebuilt from an older one, leaving fewer than w copies of the new value.</li>
<li><strong>Repair not finished</strong>: hints and anti-entropy still in flight.</li>
</ul>
<p><strong>Getting stronger guarantees</strong>:</p>
<ul>
<li><strong>ABD-style quorums</strong>: readers do <em>synchronous</em> read repair before returning, which means writing the newest value back to a quorum. Writers first read a quorum's latest version before they write. That makes plain reads and writes linearizable, though not compare-and-set.</li>
<li>Disable sloppy quorums for data that needs fresh reads.</li>
<li>Use <strong>consensus</strong> (Paxos/Raft) for compare-and-set, e.g. Cassandra lightweight transactions, or use a leader-based store for that data.</li>
<li>Operate with measurement: estimate staleness probabilistically (PBS, probabilistically bounded staleness) rather than assuming it is zero.</li>
</ul>`,
      followups: [
        "Does w = n, r = 1 remove these problems?",
        "Why doesn't Cassandra QUORUM give linearizability?",
        "How would you measure staleness in production?",
      ],
      pitfalls: [
        "'w + r > n means strong consistency / linearizability'",
        "'Read repair makes it linearizable' (only if done synchronously before returning, and still not with LWW conflicts)",
        "Forgetting that partially failed writes are not rolled back",
      ],
    },
    {
      id: "q-sloppy-quorum",
      q: "What are sloppy quorums and hinted handoff? Why did Dynamo use them, and what do they cost?",
      diff: "medium",
      section: "quorum-limits",
      a: `<p><strong>The problem</strong>: a strict quorum needs w acknowledgements from the key's <em>n home nodes</em>. During a partition, a client may reach many nodes but too few home nodes, and every write would fail. Dynamo's requirement was that "add to cart" always succeeds.</p>
<p><strong>Sloppy quorum</strong>: reads and writes go to the first n <em>healthy</em> nodes on the key's preference list. A write meant for an unreachable home node lands on a stand-in. The stand-in still counts toward w, and it keeps a <strong>hint</strong> naming the node the write was meant for. A sloppy quorum still needs w acknowledgements. It just accepts them from outside the home set.</p>
<p><strong>Hinted handoff</strong>: when the home node is reachable again, the stand-in delivers the write to it. The book compares this to sleeping on the neighbor's couch when you're locked out of your house.</p>
<p><strong>Costs</strong>:</p>
<ul>
<li>w + r &gt; n <strong>no longer guarantees overlap</strong>. The read quorum (home nodes) may not include the stand-ins, so until handoff completes, reads can be stale. It assures <strong>durability</strong> (w copies somewhere), not freshness.</li>
<li>Hints can be lost if the stand-in dies, so anti-entropy is still the backstop.</li>
</ul>
<p><strong>Product reality</strong>: according to the book, Riak enables sloppy quorums by default. Cassandra stores hints for down replicas, but hints <strong>don't count toward consistency levels</strong>. The exception is <code>ANY</code>, where a write may be acknowledged with only a hint stored. Hints older than <code>max_hint_window</code> (3 hours by default) aren't kept, so longer outages need a full repair.</p>`,
      followups: [
        "What does Cassandra's consistency level ANY actually guarantee?",
        "How would you bound staleness after a partition heals?",
        "Why is hinted handoff not a substitute for anti-entropy?",
      ],
      pitfalls: [
        "'A sloppy quorum writes to any n reachable nodes' (it still needs w acknowledgements)",
        "Claiming w + r > n still guarantees fresh reads with sloppy quorums",
        "Assuming hints make repair unnecessary",
      ],
    },

    // --- concurrent-writes ---
    {
      id: "q-lww-lost-updates",
      q: "Your Cassandra-backed service occasionally loses updates, even though every write returned success. How does last write wins cause this, and when is it acceptable?",
      diff: "medium",
      section: "concurrent-writes",
      a: `<p><strong>How LWW works</strong>: every write carries a timestamp (in Cassandra, per cell, set by the client driver or the coordinator). Replicas keep the value with the largest timestamp and discard the rest. That makes replicas converge, which is all it promises.</p>
<p><strong>Two ways it drops acknowledged writes</strong>:</p>
<ul>
<li><strong>Concurrent writes.</strong> Two clients update the same cell at about the same time. Each write reaches enough replicas to satisfy its consistency level, so each client hears "success", but only one value survives and nobody is told. For concurrent writes "latest" is an arbitrary choice.</li>
<li><strong>Clock skew, even without concurrency.</strong> If one client's clock runs fast, its write can get a higher timestamp than a later write from another machine. The later write can lose even if its client read the first value before writing (Chapter 8). NTP usually keeps clocks close, but can't promise they agree.</li>
</ul>
<p>This is not theoretical: Jepsen's 2013 partition tests found that Dynamo-style stores resolving conflicts by LWW silently lost acknowledged writes.</p>
<p><strong>When LWW is fine</strong>:</p>
<ul>
<li>Each key is written only once. The usual Cassandra advice is to use a UUID as the key, so every write creates a new key instead of overwriting one.</li>
<li>Losing a concurrent update does no harm: caches, "last seen" times, presence, an avatar.</li>
<li>LWW is applied per field rather than per record, so only edits to the same field can be lost (Figma does this per property).</li>
</ul>
<p><strong>What to use instead</strong>: use a CRDT counter for counts. Cassandra provides counter columns. For sets and carts, keep siblings and merge them, or use an OR-Set. For read-modify-write, use compare-and-set. Cassandra provides it through Paxos-based lightweight transactions.</p>
<p>To tell which writes are concurrent, use version vectors. Hybrid logical clocks, as used in CockroachDB, make timestamps follow causal order. A write never loses to one it already saw. The rule still picks an arbitrary winner for concurrent writes.</p>`,
      followups: [
        "How would you build a counter on a store that only offers LWW?",
        "What do hybrid logical clocks fix, and what don't they fix?",
        "How do you do a safe read-modify-write in Cassandra?",
      ],
      pitfalls: [
        "Believing NTP makes LWW safe",
        "Equating 'the write returned success' with 'the value is kept'",
        "Using LWW for counters, carts or other mergeable data",
      ],
    },
    {
      id: "q08",
      q: "How does Dynamo-style leaderless replication detect concurrent writes?",
      diff: "hard",
      section: "concurrent-writes",
      a: `<p>The store tracks which writes each client has seen. If B <strong>knows about</strong> A, B may overwrite it. If neither write knows about the other, they're concurrent and the store keeps both. Clocks can't tell the store which writes the client saw. Causality metadata can.</p>
<ul>
<li><strong>One replica: version numbers.</strong> The server keeps a version number per key and returns it with all current values on a read. The client merges its change with what it read, then sends the merged value and the version. The server overwrites values at or below that version because the client has seen them. It keeps higher versions as <strong>siblings</strong>, values stored side by side, because the writes are concurrent. A write without a version overwrites nothing.</li>
<li><strong>Many replicas: version vectors.</strong> Use one counter per replica. Each replica increments its own entry when it accepts a write, and it tracks the entries it has seen from the others. Compare two vectors entry by entry. If one is ≥ the other in every entry and &gt; in at least one, it is newer. If each is bigger somewhere, the writes are concurrent.</li>
<li>The client returns the vector it read (Riak's opaque <strong>causal context</strong>). That is how the store knows exactly which values to discard, and why reading from one replica and writing to another is safe.</li>
</ul>
<p>Concurrent values are returned together on the next read, and the application merges them (union for adds, tombstones for removals) or a CRDT merges them automatically. Riak 2.0 uses <strong>dotted version vectors</strong> to stop siblings from piling up.</p>
<p><strong>Contrasts worth stating</strong>: Cassandra has no siblings. It resolves every regular cell by last-write-wins on timestamps. Version vectors are also not quite the same as vector clocks. The Dynamo paper used the term "vector clocks", but for comparing replica state, version vectors are the right structure (Chapter 9).</p>`,
      followups: [
        "Why can't you just use timestamps?",
        "What happens if a client writes without sending back the version it read?",
        "How do dotted version vectors avoid sibling explosion?",
      ],
      pitfalls: [
        "'Concurrent means at the same wall-clock time'",
        "Saying Cassandra keeps siblings or uses version vectors",
        "Using 'vector clock' and 'version vector' interchangeably without qualification",
        "Forgetting that the client must read before writing",
      ],
    },
    {
      id: "q-cart-concurrent-merge",
      q: "Two devices update the same shopping cart concurrently in a Dynamo-style store. How do you make sure no add is lost and removed items do not come back?",
      diff: "hard",
      section: "concurrent-writes",
      a: `<p>Keep both changes and merge them with a rule that handles deletes. Say the phone adds eggs while the laptop adds milk. Both devices hear "OK", but <strong>last write wins</strong> keeps only the write with the higher timestamp. One add vanishes with no error.</p>
<p><strong>Step 1: track causality.</strong></p>
<ul>
<li>The store keeps a version per key (a version vector across replicas). Reads return <strong>all siblings plus the causal context</strong>.</li>
<li>Clients must <strong>read before writing</strong> and send the context back. The store then overwrites exactly what the client saw and keeps anything concurrent as a sibling.</li>
</ul>
<p><strong>Step 2: merge correctly.</strong></p>
<ul>
<li>Merging siblings by <strong>union</strong> keeps every add.</li>
<li>Removals are the trap. If the laptop removed milk while the phone's sibling still has it, union brings milk back. Dynamo's cart accepted that deleted items could resurface. To prevent it, a removal must leave a <strong>tombstone</strong> (a deletion marker with its version) that the merge respects.</li>
<li>Item-level tombstones over-correct in the other direction: a removal then beats a concurrent re-add.</li>
</ul>
<p><strong>Use an OR-Set CRDT.</strong> Every add gets a unique tag. A remove deletes only the tags it has <em>seen</em>. That means a concurrent add with a new tag survives, but a remove that saw the add still takes effect. The OR-Set merges automatically under those rules. Use a PN-Counter for each item's quantity, or a per-item LWW register if you want the last setting to win.</p>
<p>Tags, tombstones and version-vector entries take up more space over time. Clean them up once all replicas have seen them. Use dotted version vectors to keep siblings from piling up.</p>`,
      followups: [
        "Why must the client send the version back on write?",
        "How large can version vectors grow, and how is that bounded?",
        "What semantics do you want if one device removes an item while another increases its quantity?",
      ],
      pitfalls: [
        "Relying on timestamps to order writes from two devices",
        "Union merge without tombstones",
        "Confusing version vectors with Lamport timestamps",
      ],
    },
    {
      id: "q09",
      q: "What are CRDTs and when would you use them?",
      diff: "hard",
      section: "concurrent-writes",
      a: `<p><strong>CRDTs</strong> (conflict-free replicated data types) are data structures that replicas can update independently, without coordination, and merge automatically. All replicas that have seen the same updates converge to the same state.</p>
<p><strong>Two flavors</strong>:</p>
<ul>
<li><strong>State-based</strong>: replicas exchange whole states and merge them with a function that is <strong>commutative, associative and idempotent</strong>, so states can arrive in any order, any number of times.</li>
<li><strong>Operation-based</strong>: replicas broadcast operations that <strong>commute when concurrent</strong>. These need reliable delivery in causal order.</li>
</ul>
<p><strong>Common types</strong>:</p>
<ul>
<li><strong>G-Counter</strong>: one counter per replica. Merge by element-wise max (keep the larger value in each entry), and the value is the sum. <strong>PN-Counter</strong>: two G-Counters, one for increments and one for decrements.</li>
<li><strong>OR-Set</strong>: each add gets a unique tag, and a remove deletes only the tags it observed, so a concurrent add wins.</li>
<li><strong>LWW-Register</strong>: a CRDT that still drops concurrent writes. Convergent is not the same as lossless.</li>
<li><strong>Sequence CRDTs</strong> (RGA and the types in Automerge and Yjs) for collaborative text.</li>
</ul>
<p><strong>When to use them</strong>: CRDTs fit offline-first and local-first apps and tools for editing together. They're also useful for counters, sets, carts and presence in multi-region active-active systems. Examples include Riak 2.0 data types, Redis Enterprise Active-Active, Automerge, Yjs and SoundCloud's Roshi. Google Docs uses operational transformation. Figma takes ideas from CRDTs, but its server has the final say and uses LWW for each property.</p>
<p><strong>Limits</strong>: tags, tombstones and per-replica entries build up, so you need to clean up old metadata. Pick merge rules that fit the product: should an add or a remove win? <strong>Merging alone can't enforce rules that need coordination.</strong> If a balance must never go negative or a username must be unique, you still need a single leader or consensus.</p>`,
      followups: [
        "Design an add/remove set that never resurrects removed items.",
        "Why must a state-based merge be idempotent?",
        "Which business rules can't be expressed as a CRDT?",
      ],
      pitfalls: [
        "Claiming Google Docs or Figma are CRDT systems",
        "Saying CRDTs never lose data (an LWW-Register does)",
        "Ignoring metadata growth and tombstone garbage collection",
        "Using CRDTs for invariants such as non-negative balances",
      ],
    },
  ],
});
