// Chapter 7: Transactions
// Authoring guide: docs/AUTHORING.md
DDIA.registerChapter({
  id: "ch7",
  part: 2,
  number: 7,
  title: "Transactions",
  tagline: "A transaction commits or aborts as a unit, even when things go wrong. Isolation levels decide which races can still cause bugs.",
  overview: `<p>A <strong>transaction</strong> groups several reads and writes into one unit. Either the whole thing commits or it aborts. That gives the app two outcomes to handle, even if it crashes between related writes or loses the network mid-operation. Transactions can also stop two clients from overwriting each other or a reader from seeing half an update. See <a href="#/ch7/learn/why-transactions">why transactions exist</a> and why it's usually safe to retry after an abort. <strong>ACID</strong> sums up the promises, but the terms can mislead. Atomicity is about being able to abort. Consistency is the app's job, and durability lowers the odds of losing data. Isolation is where you choose which races to prevent.</p>
<p>With <strong>serializability</strong>, transactions behave as if they ran one at a time. That makes concurrency invisible to you as a programmer, but can cost you time spent waiting, aborted work, or throughput limited to one core. So most databases start you at a weaker level. PostgreSQL, Oracle and SQL Server default to read committed. MySQL defaults to repeatable read. That leaves most apps exposed to bugs they didn't opt into: read skew, lost updates, write skew and phantoms. These bugs depend on timing, rarely show up in tests and have cost real money. The name of an isolation level often hides which bugs it actually stops.</p>
<p>Start with <a href="#/ch7/learn/acid-unpacked">ACID letter by letter</a> and <a href="#/ch7/learn/aborts-and-retries">when a retry is safe</a>. Then see what each level stops. <a href="#/ch7/learn/read-committed">Read committed</a> stops dirty reads and dirty writes: transactions can't read or overwrite uncommitted data. <a href="#/ch7/learn/snapshot-isolation">Snapshot isolation</a> uses multi-version concurrency control (MVCC) to read older row versions and avoid read skew. To prevent <a href="#/ch7/learn/lost-updates">lost updates</a>, use atomic operations, locks or compare-and-set. <a href="#/ch7/learn/write-skew-phantoms">Write skew and phantoms</a> can still slip through those defenses.</p>
<p>Only serializability rules out the whole class. You can get it with <a href="#/ch7/learn/serial-execution">actual serial execution</a>, which runs one transaction at a time. With <a href="#/ch7/learn/two-phase-locking">two-phase locking</a>, you assume conflicts may happen and wait. With <a href="#/ch7/learn/ssi">serializable snapshot isolation</a>, you proceed as usual, then abort and retry when something conflicts. Chapter 9 covers two-phase commit for transactions across nodes and linearizability, the real-time promise serializability doesn't make.</p>`,

  // ------------------------------------------------------------------
  // CONCEPTS (teaching order, grouped by deep-dive section)
  // ------------------------------------------------------------------
  concepts: [
    // --- why-transactions ---
    {
      id: "multi-object-transactions",
      term: "Multi-object transactions",
      def: `One transaction can read and write <strong>several objects</strong> together, such as rows, documents or index entries. In a relational database, everything between <code>BEGIN</code> and <code>COMMIT</code> on the same client connection is one transaction.`,
      problem: `Foreign keys, denormalized documents such as a message with an unread counter, and secondary indexes all need changes to stay in sync. If each object is written on its own, a crash can leave some writes applied. A reader can also see one change before the other.`,
      why: `Without multi-object transactions, the app has to handle every partial outcome and often can't tell which writes landed after a crash. Many non-relational batch or multi-put APIs let one part fail while the rest succeeds. Almost every storage engine already makes a <strong>single-object</strong> write atomic and isolated. It uses a log for crash recovery and a lock per object, so even a 20 KB JSON document is never left half-written. Increments and compare-and-set are useful and sometimes sold as "lightweight transactions", but they can't group writes to different objects. A multi-object transaction leaves the app two outcomes: committed, or aborted and safe to retry.`,
      ex: `An inbox inserts a message row, then increments <code>unread_count</code>. A crash between writes leaves the count wrong forever. A concurrent reader could see the message with a count of 0. Bigtable only had single-row transactions. Google built Percolator (OSDI 2010) to get multi-row snapshot-isolation transactions for incremental web indexing. Cassandra's "lightweight transactions" are single-partition compare-and-set via Paxos. The 2012 Spanner paper argued that programmers should pay for overusing transactions rather than code around not having them. MongoDB 4.0 and DynamoDB both added multi-item transactions in 2018.`,
      section: "why-transactions",
    },

    // --- acid-unpacked ---
    {
      id: "acid",
      term: "ACID",
      def: `<strong>A</strong>tomicity, <strong>C</strong>onsistency, <strong>I</strong>solation and <strong>D</strong>urability are the safety guarantees a transaction is supposed to provide. Theo Härder and Andreas Reuter coined ACID in 1983, building on Jim Gray's work on transactions.`,
      problem: `Vendors and engineers needed a shorthand for transaction safety. The same label can now describe databases that behave very differently when work runs at the same time.`,
      why: `Ask which <strong>isolation level</strong> you get, which races it still allows and what "committed" means. Was the write flushed to disk with fsync? How many nodes have a copy? Atomicity is really about being able to abort on faults, not about concurrency. Consistency means the app keeps its rules, or invariants, true. The database only enforces the constraints you declare. Isolation ranges from weaker defaults to the ideal, serializability. Durability lowers the risk of losing committed data, but it can't make that risk zero.`,
      ex: `PostgreSQL, Oracle and SQL Server all default to <strong>read committed</strong>. With concurrent requests, a transaction that checks the balance and then debits can still overdraw an account. Oracle calls its snapshot isolation level SERIALIZABLE. MySQL's REPEATABLE READ doesn't detect lost updates. All ship under the same four letters.`,
      section: "acid-unpacked",
    },
    {
      id: "base",
      term: "BASE",
      def: `<strong>B</strong>asically <strong>A</strong>vailable, <strong>S</strong>oft state, <strong>E</strong>ventual consistency. The idea is to stay available even when replicas, or copies of data, temporarily disagree.`,
      problem: `Large-scale web services that gave up transactions to stay available needed a slogan to contrast with ACID.`,
      why: `BASE is even vaguer than ACID: it tells you how a system is designed, but gives no guarantees about which anomalies to expect. It's mostly a way to say "not ACID". The app has to reconcile the data by retrying, making updates safe to repeat (idempotent), or merging conflicts. The either-or framing hasn't aged well: many systems that launched without transactions later added them.`,
      ex: `Fox, Gribble, Chawathe, Brewer and Gauthier coined BASE in "Cluster-Based Scalable Network Services" (SOSP 1997). Dan Pritchett popularized it in his 2008 ACM Queue article "BASE: An Acid Alternative". His example splits one logical update into steps linked by a persistent queue. Each step is safe to run again.<br><br>In Dynamo-style stores like Cassandra and Riak, you can tune the quorum, or how many replicas must respond. They lack multi-key transactions. They settle conflicts with last-write-wins or keep competing versions called siblings. See <a href="#/ch5/concepts/last-write-wins">Chapter 5</a>. In 2018, MongoDB 4.0 and DynamoDB both added multi-item transactions.`,
      section: "acid-unpacked",
    },
    {
      id: "atomicity",
      term: "Atomicity",
      def: `If a fault interrupts a transaction after some writes have landed, the database <strong>aborts</strong> it and discards all its writes. A better name for this all-or-nothing behavior is <strong>abortability</strong>.`,
      problem: `A process crash, power loss, network failure, full disk or constraint violation can interrupt a series of writes. Without atomicity, the app can be left with partial changes it can't find or undo.`,
      why: `A retry starts from a clean slate only if you <em>know</em> the earlier attempt aborted. If COMMIT times out, you don't know the outcome. See <a href="#/ch7/learn/aborts-and-retries">aborts and retries</a> for idempotency keys. During recovery the database checks the <a href="#/ch3/concepts/write-ahead-log-redo-log">write-ahead log</a> and rolls back transactions with no commit record. InnoDB, Oracle and SQL Server apply undo records. PostgreSQL leaves the aborted transaction's row versions in place, but they're invisible because it never committed. VACUUM removes them later.`,
      ex: `A transfer debits Savings and credits Checking. With two auto-committed UPDATEs, a crash between them makes $100 vanish. In one transaction, recovery finds no COMMIT record and discards the debit. Atomicity here is <strong>not about concurrency</strong>, and it's unrelated to linearizability or atomic CPU instructions. With Java's <code>AtomicInteger</code> or C++'s <code>std::atomic</code>, "atomic" means no other thread sees a half-done operation. In ACID terms, that's isolation.`,
      section: "acid-unpacked",
    },
    {
      id: "consistency-acid",
      term: "Consistency (the C in ACID)",
      def: `The app's rules, or <strong>invariants</strong>, hold before and after each transaction. For example, credits and debits must balance.`,
      problem: `Teams needed a name for "the data still makes sense". Putting it in ACID made people think the database guarantees that on its own.`,
      why: `Keeping the rules true is mostly the <strong>application's responsibility</strong>. The database enforces only what you <strong>declare</strong>: NOT NULL, UNIQUE, foreign keys, CHECK constraints and PostgreSQL's exclusion constraints. CHECK sees one row at a time. For rules across rows, such as "total balances unchanged", every transaction needs correct logic <em>and</em> enough isolation. Atomicity, isolation and durability are database properties. The app uses them to achieve consistency, which is why the C arguably doesn't belong in ACID.<br><br>Don't confuse it with eventual consistency, where replicas converge. See <a href="#/ch5/concepts/eventual-consistency">Chapter 5</a>. Consistent hashing is about placement (Chapter 6). CAP's C means linearizability (<a href="#/ch9/concepts/linearizability">Chapter 9</a>).`,
      ex: `Debits and credits across all accounts must balance. <code>CHECK (balance &gt;= 0)</code> stops one row going negative. Only the transfer code can enforce the rule that each transfer adds exactly what it takes. A CHECK can't enforce a hospital's "at least one doctor on call per shift" rule either, because it spans rows. Use serializable isolation or explicit locks to prevent <a href="#/ch7/learn/write-skew-phantoms">write skew</a>.`,
      section: "acid-unpacked",
    },
    {
      id: "isolation",
      term: "Isolation",
      def: `Transactions running at the same time shouldn't interfere with each other. The ideal is <strong>serializability</strong>: the outcome is as if they ran one at a time.`,
      problem: `When several clients touch the same data, the resulting races depend on timing and are almost impossible to test for.`,
      why: `Of the ACID guarantees, isolation varies most between products and matters most for correctness. Serializable isolation can mean waiting, aborts or lower throughput, so most databases default to <strong>weaker levels</strong>. PostgreSQL, Oracle and SQL Server default to read committed. MySQL InnoDB defaults to repeatable read. Oracle's SERIALIZABLE level is actually snapshot isolation. Instead of trusting a level's name, ask which bugs it allows. This chapter works through them in order: dirty read, dirty write, read skew, lost update, write skew and phantom.`,
      ex: `Flexcoin, a Bitcoin bank, shut down in March 2014 after an attacker sent thousands of transfer requests at once. They moved coins repeatedly before balances updated. About 896 BTC were lost. ACIDRain (SIGMOD 2017) found 22 similar concurrency attacks in 12 popular e-commerce applications using their databases' default isolation. One example was overspending gift cards.`,
      section: "acid-unpacked",
    },
    {
      id: "durability",
      term: "Durability",
      def: `A committed transaction's data should survive a node crash. Before confirming the commit, the database writes it to <strong>non-volatile storage</strong>, usually through a write-ahead log, or <strong>replicates</strong> it to other nodes, or both.`,
      problem: `Data in memory doesn't survive a power cut. A commit that the database called "successful" could vanish when the machine goes down.`,
      why: `Ask what the database waits for before it says "committed". It may confirm from memory, flush the local log with fsync, copy data to followers or copy it across regions. Each step can survive bigger failures but adds time to the commit. None is foolproof: copies that lag behind (asynchronous replicas) can lose acknowledged writes on failover. A shared bug or power feed can take out several replicas together.<br><br>A Google field study (FAST 2016) found that 30 to 80 percent of SSDs developed bad blocks within four years of deployment. And in 2018 PostgreSQL developers found that a failed fsync on Linux could clear the error and mark dirty pages clean. Retrying fsync then reported success even though data was gone. The early-2019 fix was to PANIC and recover from the write-ahead log (WAL). In practice, durability comes from disk, replication and backups combined.`,
      ex: `MySQL's default, <code>innodb_flush_log_at_trx_commit=1</code>, flushes the redo log at every commit. Settings 0 and 2 trade up to about a second of commits for speed. PostgreSQL's <code>synchronous_commit = off</code> can lose the most recent commits in a crash without corrupting anything. Redis with its append-only file (AOF) and <code>appendfsync everysec</code> can lose about the last second of writes. Spanner and CockroachDB confirm a commit only after a majority of replicas have it in their consensus log. Spanner uses Paxos, and CockroachDB uses Raft.`,
      section: "acid-unpacked",
    },

    // --- aborts-and-retries ---
    {
      id: "safe-retries",
      term: "Retrying aborted transactions",
      def: `An abort leaves no database changes, so the app can retry the <strong>whole transaction</strong>, including its reads and decisions. Retry only <strong>transient</strong> errors, such as a deadlock, serialization failure or failover.`,
      problem: `An abort is useful only if the app can do something about it. Naive retry loops can charge twice, send repeat emails or flood a database that's already overloaded. Leaderless, best-effort stores (Chapter 5) don't even abort: they apply what they can and leave the cleanup to the app.`,
      why: `When retrying, issue ROLLBACK and start again from BEGIN. PostgreSQL marks the whole transaction aborted after any error. On a lock wait timeout, InnoDB rolls back just the failed statement unless <code>innodb_rollback_on_timeout</code> is on. On a deadlock, it rolls back the whole transaction. ORMs such as Rails's ActiveRecord and Django raise an exception on abort instead of retrying.<br><br>If the database committed but its acknowledgement got lost, a retry may run the work twice. Guard against unknown outcomes with a client-generated <strong>idempotency key</strong> saved in the same transaction. Retries can also add to overload. Cap them and use exponential backoff with jitter: wait longer each time and vary the delay at random. A permanent error such as a constraint violation won't go away on retry. An abort can't undo an email or a payment API call. Send those after commit through an <a href="#/ch11/concepts/dual-writes-problem">outbox</a> or make them safe to repeat too. If the client dies mid-retry, its write is lost.`,
      ex: `Stripe's API accepts an <code>Idempotency-Key</code> header. Retrying a charge with the same key returns the saved result instead of charging twice. Stripe rejects the same key with different parameters and may prune keys after at least 24 hours.<br><br>Retry PostgreSQL 40001 for serialization failure and 40P01 for deadlock. In MySQL, retry 1213 for deadlock and 1205 for lock wait timeout. Don't retry 23505 (unique violation) unless it's your own idempotency key. That means "already done". Marc Brooker's 2015 AWS post showed that exponential backoff with jitter breaks up clusters of retries. With 100 contending clients, it more than halved the total number of calls. <a href="#/ch12/concepts/idempotence-via-operation-ids">Chapter 12</a> extends the idea to end-to-end operation IDs.`,
      section: "aborts-and-retries",
    },

    // --- read-committed ---
    {
      id: "weak-isolation",
      term: "Weak isolation levels",
      def: `Weak isolation levels improve performance by blocking some concurrency bugs, or anomalies, and allowing others. They fall short of serializability: <strong>read uncommitted, read committed, and snapshot isolation (often called repeatable read)</strong>.`,
      problem: `Serializable isolation used to be too expensive for most workloads. Databases shipped cheaper levels, and most apps run on them by default.`,
      why: `Find out which bugs your level allows, then protect each sensitive spot with atomic updates, locks or constraints. An ACID label won't tell you that. Read uncommitted stops dirty writes. Read committed also stops dirty reads. Snapshot isolation also stops read skew and keeps read-only queries free of phantoms. Serializable isolation stops them all, including write skew. Vendor names don't always match behavior, so test what you rely on. Kleppmann's Hermitage project did that across many databases in 2014.`,
      ex: `PostgreSQL, Oracle and SQL Server default to read committed. MySQL InnoDB defaults to repeatable read. So most apps run at a weak level nobody explicitly picked. CockroachDB is an exception: it defaults to SERIALIZABLE. In 2014 check-then-act races of the kind weak isolation allows cost Flexcoin and, reportedly, Poloniex real bitcoin.`,
      section: "read-committed",
    },
    {
      id: "read-committed",
      term: "Read committed",
      def: `You see only committed data (<strong>no dirty reads</strong>) and overwrite only committed data (<strong>no dirty writes</strong>). Read committed is the default in PostgreSQL, Oracle and SQL Server.`,
      problem: `Without these protections, a reader could see half-finished work or changes that later roll back. Two writers could mix their updates across rows, so the listing goes to Bob and the invoice goes to Alice.`,
      why: `Read committed is the cheapest level most apps can live with. Writers hold row-level write locks until commit, when all their changes become visible at once. Most databases keep the old committed value for readers. With MVCC, readers never have to wait for the writer.<br><br>Read locks also stop dirty reads, but one long write could block every reader of the rows it touches. DB2 and SQL Server without READ_COMMITTED_SNAPSHOT do take short read locks. This level still allows read skew, lost updates from application read-modify-write, and write skew. One subtlety: in PostgreSQL a single <code>UPDATE ... SET n = n + 1</code> is safe even here. The second writer waits for the row lock, then re-evaluates the update against the newest committed version.`,
      ex: `PostgreSQL takes a fresh MVCC snapshot for each statement. Oracle rebuilds a consistent view for each statement from undo records. SQL Server on-premises uses locks unless <code>READ_COMMITTED_SNAPSHOT</code> is on. Azure SQL Database enables that option by default. MySQL InnoDB allows READ COMMITTED but defaults to REPEATABLE READ.`,
      section: "read-committed",
    },
    {
      id: "dirty-read",
      term: "Dirty read",
      def: `Reading data another transaction has written but <strong>not yet committed</strong> (ANSI phenomenon P1). Prevented at read committed and above.`,
      problem: `Readers could see part of a multi-row update, or data from a transaction that later rolls back.`,
      why: `You might see a new message without the unread count going up. If the writer aborts, you've displayed or acted on data that never committed. Most databases stop this without read locks: they return the old committed value until the writer commits.`,
      ex: `SQL Server's widely used <code>WITH (NOLOCK)</code> hint means read uncommitted. Queries can return rows that later roll back. Microsoft warns that these scans can even skip rows or read one twice if concurrent writes move them. A banking app at read uncommitted could show $400 on a phone's balance screen from a transfer that later rolls back.`,
      section: "read-committed",
    },
    {
      id: "dirty-write",
      term: "Dirty write",
      def: `A dirty write overwrites a value another transaction has <strong>written but not yet committed</strong> (Berenson et al.'s P0). At every isolation level, even read uncommitted, the second writer waits on a row lock until the first commits or aborts.`,
      problem: `If two transactions mix their uncommitted writes row by row, the result can match neither one. It's also unclear how to roll back a write if the value you'd restore is itself uncommitted.`,
      why: `When two transactions both read 42 and write 43, the second write happens <em>after</em> the first commits. That's a <a href="#/ch7/concepts/lost-update">lost update</a>, which read committed allows, rather than a dirty write.`,
      ex: `Buying a car updates the buyer on the listing and the recipient on the invoice. If Alice and Bob buy at the same time, dirty writes can put Bob on the listing and send Alice the invoice. With row write locks, Bob waits at his first write until Alice commits, then overwrites both rows consistently.`,
      section: "read-committed",
    },

    // --- snapshot-isolation ---
    {
      id: "non-repeatable-read-read-skew",
      term: "Non-repeatable read / read skew",
      def: `In a <em>non-repeatable (fuzzy) read</em>, one transaction reads a row twice and gets two different committed values. With <em>read skew</em>, it reads different objects at <strong>different points in time</strong>, before and after another transaction commits.`,
      problem: `ANSI calls the first case P2, and Berenson et al. call the second A5A. During a transfer, a long read might see $500 + $400 = $900, a total that never existed.`,
      why: `Read committed allows this, but using one snapshot for the whole transaction prevents it. All the values were committed, just not as part of the same state. A page refresh hides it. A backup that copies a busy database for hours mixes old and new data, and restoring it makes the inconsistency permanent. Analytics can give nonsense results, and integrity checks can raise false alarms. Read locks would fix it, but then the backup could block writers for hours.`,
      ex: `Alice has $500 in each of two accounts. While she looks, a transfer moves $100 from account 2 to account 1. Her app reads account 1 before the transfer commits ($500) and account 2 after ($400). For a moment $100 seems to have vanished. <code>pg_dump</code> and <code>mysqldump --single-transaction</code> avoid this by running the whole dump inside one snapshot.`,
      section: "snapshot-isolation",
    },
    {
      id: "snapshot-isolation",
      term: "Snapshot isolation (often labeled repeatable read)",
      def: `Each transaction reads from a <strong>consistent snapshot</strong> that includes what had committed at the start and nothing committed later. The database uses <a href="#/ch7/concepts/mvcc">MVCC</a> to keep row versions, but writers still take row write locks.`,
      problem: `A long read needs a consistent view, but holding read locks for that long would block writers.`,
      why: `<strong>Readers and writers don't block each other</strong>, so a long read can get a consistent view alongside normal traffic. Snapshot isolation stops dirty reads, dirty writes, read skew and phantoms in read-only queries. It does <strong>not</strong> stop write skew. Lost-update detection depends on the database. PostgreSQL REPEATABLE READ, Oracle SERIALIZABLE and SQL Server SNAPSHOT abort the second writer, but MySQL REPEATABLE READ doesn't. The cost is keeping old row versions around as long as the oldest snapshot might need them.`,
      ex: `Berenson et al. defined snapshot isolation in 1995, but it's not in the SQL standard, so names vary. PostgreSQL and, loosely, MySQL call it REPEATABLE READ. Oracle calls it SERIALIZABLE, and SQL Server calls it SNAPSHOT. PostgreSQL and Oracle default to read committed with a snapshot per statement. On-premises SQL Server also defaults to read committed but uses locks unless READ_COMMITTED_SNAPSHOT (RCSI) is on. MySQL InnoDB defaults to its own repeatable read.<br><br><code>pg_dump</code> runs inside a REPEATABLE READ snapshot. MongoDB's multi-document transactions (4.0+) read from a snapshot and give you snapshot isolation, not serializability. Percolator added snapshot-isolated transactions on top of Bigtable. Hermitage shows that Oracle's SERIALIZABLE lets write skew through, just as snapshot isolation does.`,
      section: "snapshot-isolation",
    },
    {
      id: "mvcc",
      term: "MVCC (multi-version concurrency control)",
      def: `MVCC keeps several committed <strong>versions of each row</strong> so each transaction can read the one visible in its snapshot. Each version records the IDs of the transactions that created and deleted it.`,
      problem: `Without row versions, a long read would need locks that block writers to keep its view consistent. Without those locks it could see read skew.`,
      why: `The <strong>visibility rule</strong> starts with the transaction that created a version. It must have committed by the time the database took the snapshot. It can't be on the in-progress list, have a later transaction ID (txid), or have aborted. The creator must pass that test. The version must also have no deleter, or its deleter must fail the same test. An UPDATE marks a version deleted and inserts a new one. Read committed takes a fresh snapshot per statement. Snapshot isolation keeps one for the whole transaction.<br><br>Garbage collection (VACUUM in PostgreSQL) removes versions no transaction can still see. A long transaction keeps old versions alive and can bloat PostgreSQL tables and indexes. VACUUM also needs to freeze old 32-bit transaction IDs to prevent them from wrapping around. Oracle and InnoDB rebuild old versions from undo logs instead. A long Oracle query can fail with ORA-01555 "snapshot too old" rather than bloating the table.`,
      ex: `PostgreSQL stores <code>xmin</code> for the creator and <code>xmax</code> for the deleter on each tuple. Autovacuum cleans up old versions. A HOT update skips index maintenance if no indexed column changes and the new version fits on the same page. PostgreSQL assigns a permanent txid only at a transaction's first write. At REPEATABLE READ it takes the snapshot at the first statement, not at BEGIN.<br><br>CouchDB, Datomic and LMDB use append-only (copy-on-write) B-trees. Each write transaction creates a new root, and each root is a consistent snapshot. In its 2016 post on moving from Postgres to MySQL, Uber cited the extra writes due to MVCC (write amplification) as one reason.`,
      section: "snapshot-isolation",
    },

    // --- lost-updates ---
    {
      id: "lost-update",
      term: "Lost update",
      def: `Two transactions <strong>read the same value, change it in app code and write it back</strong>. The second write silently overwrites the first change, a lost update (Berenson et al.'s P4).`,
      problem: `This is one of the most common write-write races. Numbers slowly drift: two likes become one, two deposits become one, and nothing raises an error.`,
      why: `Try an <a href="#/ch7/concepts/atomic-write-operations">atomic write operation</a> first. If the logic doesn't fit in one statement, take an explicit lock with <code>SELECT ... FOR UPDATE</code>. Next, consider <a href="#/ch7/concepts/compare-and-set">compare-and-set</a> on a version column. You can also rely on automatic detection where it's available. PostgreSQL REPEATABLE READ aborts the second writer with "could not serialize access due to concurrent update". Oracle SERIALIZABLE (ORA-08177) and SQL Server SNAPSHOT also abort it. Read committed and MySQL REPEATABLE READ allow lost updates.<br><br>Locks and compare-and-set (CAS) assume one up-to-date copy. Multi-leader and leaderless systems accept concurrent writes on different replicas. Many default to <a href="#/ch5/concepts/last-write-wins">last-write-wins</a>, which loses updates by design. Keep and merge competing versions (siblings) or use <a href="#/ch5/concepts/crdts">CRDTs</a> instead.`,
      ex: `Two users like a post at once and the ORM runs <code>post.likes += 1; post.save()</code> for each. The count goes from 42 to 43, not 44. The same thing happens when two editors save the same wiki page and one edit disappears. Or two requests append to a list in one JSON document and one item goes missing. Jepsen's 2023 analysis of MySQL 8.0.34 found lost updates under REPEATABLE READ, in line with Hermitage's earlier results.`,
      section: "lost-updates",
    },
    {
      id: "atomic-write-operations",
      term: "Atomic write operations",
      def: `The database reads, changes and writes the value in a <strong>single operation</strong>, such as <code>UPDATE t SET n = n + 1</code>. It holds an exclusive lock on the object for the whole operation or runs all such operations on one thread.`,
      problem: `Doing read-modify-write in application code lets concurrent clients overwrite each other's changes (lost updates).`,
      why: `If the change fits in one operation, let the database apply it to the latest value with no app-side read or retry loop. Holding the exclusive lock for both the read and the write is sometimes called <em>cursor stability</em>. In PostgreSQL, <code>UPDATE ... SET n = n + 1</code> works even at read committed. The second writer waits for the row lock, then re-evaluates the update against the newest version.<br><br>Editing free text or checking complex rules may not fit in one operation, and ORMs make the unsafe version easy to write. Every increment of the same row waits its turn on the lock, so a viral counter becomes a hot row.`,
      ex: `In SQL, use <code>UPDATE counters SET n = n + 1 WHERE key = 'foo'</code>. MongoDB has <code>$inc</code> and <code>$push</code>. Redis has <code>INCR</code>, <code>LPUSH</code> and <code>ZINCRBY</code>. DynamoDB has atomic counters via <code>UpdateItem</code>. In Django, <code>Post.objects.filter(pk=1).update(likes=F("likes") + 1)</code> is atomic. <code>post.likes += 1; post.save()</code> is not. Rails's <code>update_counters</code> issues a single atomic UPDATE.`,
      section: "lost-updates",
    },
    {
      id: "compare-and-set",
      term: "Compare-and-set (optimistic locking)",
      def: `A write succeeds only if the value, or better yet its <strong>version number</strong>, still matches what you read. For example, <code>UPDATE ... WHERE id = 1 AND version = 7</code> updates zero rows if someone else changed the version, so re-read and retry.`,
      problem: `Holding locks while a user edits or the app works out what to write is expensive. Blind writes can lose someone else's update.`,
      why: `Compare-and-set is <strong>optimistic</strong>: you work without a lock, then re-read and retry if someone else got there first. Comparing version numbers is cheaper than comparing the old contents and avoids the ABA problem. That's when a value changes and then changes back, so it looks untouched. Check how your database evaluates the WHERE clause. Compare-and-set (CAS) won't protect you if the check uses an old snapshot. At read committed, PostgreSQL and MySQL recheck the UPDATE's WHERE against the latest committed row, so CAS works there. PostgreSQL REPEATABLE READ aborts the second writer instead. When many updates conflict, retries pile up, so CAS works best when conflicts are rare.`,
      ex: `The HTTP If-Match/ETag pair checks the version: send the <code>ETag</code> you read in <code>If-Match</code>. A stale PUT gets 412 Precondition Failed. Kubernetes uses <code>resourceVersion</code>: a stale update gets 409 Conflict, so controllers re-read and retry. DynamoDB checks a version attribute through condition expressions. JPA/Hibernate uses <code>@Version</code> and raises OptimisticLockException. Rails uses <code>lock_version</code> and raises StaleObjectError. Redis uses <code>WATCH</code> with MULTI/EXEC.`,
      section: "lost-updates",
    },

    // --- write-skew-phantoms ---
    {
      id: "write-skew",
      term: "Write skew",
      def: `Two transactions read the same data and use it to decide they can write. Each write is valid alone, but together they break a rule, even if they touch <strong>different objects</strong>.`,
      problem: `The data each transaction used to make its decision is its <strong>premise</strong>. A rule like "at least one doctor on call" can break even though nobody writes the same row twice. Berenson et al. call this A5B. If the writes hit the same object instead, you'd have a lost update or a dirty write.`,
      why: `Write skew can happen without two transactions writing the same row. Atomic operations and row-level lost-update checks can't catch it, and snapshot isolation itself allows it. That's true at PostgreSQL REPEATABLE READ, MySQL REPEATABLE READ, Oracle SERIALIZABLE and SQL Server SNAPSHOT. Use <strong>serializable</strong> isolation, a constraint such as UNIQUE or EXCLUDE, or <a href="#/ch7/concepts/materializing-conflicts">materialize the conflict</a>.<br><br>You can also lock every row the decision depends on: <code>SELECT * FROM doctors WHERE on_call AND shift_id = 1234 FOR UPDATE</code>. Count the rows in the app, since PostgreSQL rejects FOR UPDATE with <code>COUNT(*)</code>. That only works if the rows exist. If the decision depends on no rows matching, the conflict is a <a href="#/ch7/concepts/phantom">phantom</a>.`,
      ex: `Alice and Bob are both on call for shift 1234. Each asks "at least two on call?", sees 2 and takes only themselves off. Both commit, and nobody's on call. The same race can double-book a meeting room or let two players move different pieces onto the same square. Two sign-ups can claim one username, or two purchases can each check that the balance covers them. ACIDRain (2017) used this race to overspend gift cards in real e-commerce applications.`,
      section: "write-skew-phantoms",
    },
    {
      id: "phantom",
      term: "Phantom",
      def: `A write in one transaction <strong>changes the result of a search query</strong> another transaction used to make a decision, causing write skew. ANSI's narrower P3 <em>phantom read</em> means re-running a range query returns a different set of rows.`,
      problem: `Checks for the absence of rows can't be protected by row locks, because the conflicting row doesn't exist yet.`,
      why: `Snapshot isolation prevents phantoms in <strong>read-only</strong> queries, but it doesn't protect writes based on "no rows match". PostgreSQL's REPEATABLE READ prevents P3 phantom reads even though the standard allows them there. And it's not just INSERTs and DELETEs that change the set of matching rows: UPDATEs can move rows into or out of a range.<br><br>What <code>SELECT ... FOR UPDATE</code> does on an empty result depends on the database. PostgreSQL and Oracle lock nothing, so the phantom can slip through. At REPEATABLE READ or SERIALIZABLE, MySQL InnoDB takes next-key (gap) locks that block the conflicting INSERT. That often ends in a deadlock. InnoDB doesn't lock gaps for searches at READ COMMITTED.<br><br>Use predicate or index-range locks with two-phase locking (2PL), serializable snapshot isolation (SSI), constraints or materialized conflict rows.`,
      ex: `To book room 123, SELECT bookings that overlap 12:00 to 13:00. If none match, INSERT. Claiming a username has the same race. Rails's <code>validates_uniqueness_of</code> checks before inserting, so concurrent requests can slip duplicates past it. Bailis et al. describe this in "Feral Concurrency Control" (SIGMOD 2015). A UNIQUE index is the reliable fix.`,
      section: "write-skew-phantoms",
    },
    {
      id: "materializing-conflicts",
      term: "Materializing conflicts",
      def: `Create rows just to give transactions something to lock with FOR UPDATE, such as one row per room per time slot. That gives you a lock even when you're checking for the <strong>absence</strong> of a booking.`,
      problem: `When the check is "no rows match", FOR UPDATE has nothing to lock. That's how a phantom can cause write skew.`,
      why: `An ordinary row lock can handle a phantom once both transactions have the same row to lock. It's error-prone, though, and it pushes concurrency control into the data model: you must create those rows ahead of time and maintain them, and every code path has to lock them. Treat it as a last resort. Constraints or serializable isolation are usually better.<br><br>You need a <strong>fresh read after the lock</strong>, as you get at read committed. In PostgreSQL REPEATABLE READ, a lock-only <code>FOR UPDATE</code> raises no error after waiting. The next check still reads the old snapshot, so you can still double-book. UPDATE the slot row instead so the first updater wins and the other aborts, or use SERIALIZABLE.`,
      ex: `Create a <code>time_slots(room_id, slot_start)</code> table with one row per room per 15 minutes for the next six months. Lock the slot with FOR UPDATE before checking bookings. Or lock the room's own row with <code>SELECT id FROM rooms WHERE id = 123 FOR UPDATE</code> so all bookings for that room run one at a time. To check for double spending in a ledger, lock the account row before inserting spend entries.`,
      section: "write-skew-phantoms",
    },

    // --- serial-execution ---
    {
      id: "serializable-isolation",
      term: "Serializable isolation",
      def: `With the strongest isolation level, transactions produce the same result as if they ran <strong>one at a time in some serial order</strong>. The order doesn't have to match when they started.`,
      problem: `Bugs under weak isolation are subtle, vary across databases and are hard to test for. Serializable isolation prevents every anomaly in this chapter.`,
      why: `Serializable isolation replaces fixes that every code path has to remember, like an atomic update, a lock, a slot table or a constraint. Databases can get it by running transactions one at a time, using two-phase locking, or using serializable snapshot isolation. You pay in waiting, aborts or throughput limited to one core. The app must retry transactions that abort.<br><br>Serializable isolation says nothing about real-time recency, which is the promise of <a href="#/ch9/concepts/serializability-vs-linearizability">linearizability</a> (Chapter 9). Put the two guarantees together and you get strict serializability.`,
      ex: `Serializable isolation is rarely the default, but CockroachDB, Spanner, FoundationDB and SQLite are exceptions. PostgreSQL has used SSI for SERIALIZABLE since 9.1. It only protects transactions that run at SERIALIZABLE themselves. MySQL InnoDB and SQL Server use two-phase locking (2PL) at SERIALIZABLE. VoltDB and Redis run transactions serially. Spanner's external consistency is strict serializability. Oracle's SERIALIZABLE is snapshot isolation and allows write skew.`,
      section: "serial-execution",
    },
    {
      id: "actual-serial-execution",
      term: "Actual serial execution",
      def: `Run transactions <strong>one at a time on a single thread</strong>, one thread per partition. The result is serializable without any concurrency control.`,
      problem: `Locking for serializability was slow and complicated. Around 2007, cheap RAM and short online transaction processing (OLTP) transactions made running one at a time a faster option.`,
      why: `One thread can beat a concurrent engine by skipping lock and latch coordination. The 2008 study "OLTP Through the Looking Glass" found that most instructions in a traditional engine went to buffer management, latching, locking and logging. To make serial execution practical, keep transactions short and submit them whole as stored procedures. The active data has to fit in memory, writes can't exceed one core's throughput per partition, and transactions across partitions should be rare.<br><br>One slow transaction stalls everyone behind it. Interactive transactions aren't possible. Cross-partition transactions need coordination and run much more slowly. VoltDB reported about 1,000 cross-partition writes per second, orders of magnitude below its single-partition rate, a figure DDIA cites. Rarely used data can stay on disk if the engine aborts a transaction that needs it, loads the data, and restarts it. That's called anti-caching.`,
      ex: `VoltDB is the commercial descendant of the H-Store prototype. It runs a transaction as a Java stored procedure on the thread that owns its partition. Redis executes commands on one thread, so MULTI/EXEC and Lua scripts run without interleaving. Datomic sends every write through a single transactor. The LMAX exchange runs its business logic on one in-memory thread at about 6 million orders per second (Fowler, 2011).`,
      section: "serial-execution",
    },
    {
      id: "stored-procedures",
      term: "Stored procedures (for serial execution)",
      def: `Send the <strong>entire transaction's logic</strong> to the database in one procedure call. It runs start to finish without network round trips, which single-threaded engines require.`,
      problem: `Interactive transactions spend most of their time waiting on the network or on the app. A single-threaded engine would sit idle while blocking everyone else.`,
      why: `Sending the whole transaction at once keeps the thread busy instead of waiting for the app. If the procedure gives the same result each time, the database can replicate by running it again. VoltDB runs the same procedure on each replica instead of sending row changes. That takes APIs that give consistent values for the current time and random numbers.<br><br>The old vendor languages PL/SQL, T-SQL and PL/pgSQL feel dated. Modern engines use general-purpose languages instead. Code in the database is harder to version, test, deploy, debug and monitor. And since the database is shared, one badly written procedure can hurt every user.`,
      ex: `VoltDB uses Java procedures. Datomic uses transaction functions in Java or Clojure. Redis runs Lua with <code>EVAL</code> and has Functions since Redis 7. A Redis script can run past the busy threshold without being killed. The threshold is 5 seconds by default and went from <code>lua-time-limit</code> to <code>busy-reply-threshold</code> in Redis 7. Other clients get BUSY errors until the script finishes or someone kills it. That's an outage, so keep scripts tiny.`,
      section: "serial-execution",
    },

    // --- two-phase-locking ---
    {
      id: "two-phase-locking",
      term: "Two-phase locking (2PL)",
      def: `For serializability, reads take <strong>shared (S)</strong> locks and writes take <strong>exclusive (X)</strong> locks, so reads and writes block each other. A transaction takes locks in a growing phase and releases them in a shrinking phase, without taking any more.`,
      problem: `Without read locks, a write can change the facts a reader based its decision on. Two-phase locking prevents this by making reads block conflicting writes.`,
      why: `Releasing a lock before taking another breaks the serializability guarantee. Basic 2PL forbids that and is already conflict-serializable. But if a transaction releases write locks early, others can read its uncommitted data. If it aborts, those other transactions may have to abort too. Those are cascading aborts. Strict 2PL holds write locks to the end. Rigorous (or strong strict) 2PL, the form DDIA describes and databases implement, holds <strong>every lock until commit or abort</strong>. Two-phase locking is pessimistic: transactions wait rather than risk a conflict. It's unrelated to two-phase <em>commit</em>.<br><br>Row locks alone don't stop phantoms, so 2PL also needs <a href="#/ch7/concepts/predicate-locks-index-range-locks">predicate or index-range locks</a>. Slow transactions make others queue, so tail latency, the wait for the slowest requests, becomes unpredictable. <a href="#/ch7/concepts/deadlock">Deadlocks</a> are far more common than at read committed because reads take locks too. That's why 2PL fell out of favor as a default.`,
      ex: `MySQL InnoDB uses 2PL at SERIALIZABLE, where plain SELECTs take locks when autocommit is off. SQL Server uses key-range locks at SERIALIZABLE. DB2 uses 2PL at REPEATABLE READ, and Google Spanner uses it with wound-wait for read-write transactions. It's still in use alongside MVCC. Eswaran, Gray, Lorie and Traiger showed in 1976 that two-phase locking yields serializable executions.`,
      section: "two-phase-locking",
    },
    {
      id: "predicate-locks-index-range-locks",
      term: "Predicate locks / index-range locks",
      def: `A <strong>predicate lock</strong> is a shared lock on a search condition that covers every matching row, even ones that don't exist yet. An <strong>index-range (next-key) lock</strong> is a cheaper substitute that locks a range of an index covering the search condition.`,
      problem: `Plain row locks can't lock rows that don't exist yet, so phantoms get through 2PL.`,
      why: `Two-phase locking is serializable with predicate locks: any insert, update or delete must wait if its old or new row matches the condition. Few databases do this because checking each write against many active conditions is slow. An index-range lock is cheaper to check because any conflicting write must touch the same range. It may cover more rows than the condition needs and block some writes unnecessarily. Without a suitable index, the database falls back to locking the whole table. That's safe but kills concurrency, so index the columns you check.`,
      ex: `A predicate lock can cover bookings for room 123 that overlap 12:00 to 13:00. An index-range lock might cover every booking for room 123. InnoDB's next-key lock covers a record and the gap before it. That's why an empty FOR UPDATE range blocks a conflicting INSERT at REPEATABLE READ. SQL Server's SERIALIZABLE takes key-range locks. PostgreSQL's SSI "predicate locks" (SIReadLock in <code>pg_locks</code>) never block. They mark reads so a conflict can lead to an abort. A sequential scan takes one on the whole relation.`,
      section: "two-phase-locking",
    },
    {
      id: "deadlock",
      term: "Deadlock",
      def: `A deadlock is a cycle of two or more transactions, each <strong>waiting for a lock another holds</strong>. None can proceed until the system breaks the cycle.`,
      problem: `Deadlocks are common under 2PL, especially when two transactions both take shared locks to read and then both try to write.`,
      why: `Databases can detect a cycle in the wait-for graph, which records who is waiting on whom, then abort a victim. InnoDB checks for a cycle on every lock wait by default. PostgreSQL checks only when the wait exceeds <code>deadlock_timeout</code> (default: 1 s). The app gets an error for the transaction it must retry: PostgreSQL 40P01, MySQL 1213 or Oracle ORA-00060. Lock-wait timeouts are a blunter tool. InnoDB's <code>innodb_lock_wait_timeout</code> defaults to 50 s.<br><br>Other databases use transaction age to prevent cycles. In <strong>wait-die</strong>, an older transaction waits for a younger one, while a younger one aborts. In <strong>wound-wait</strong>, the older transaction aborts (wounds) a younger lock holder, while a younger one waits. In the app, lock in a consistent order and take write locks up front instead of upgrading from read locks. Keep transactions short, index what you search, and retry the whole transaction with backoff.`,
      ex: `A pays B while B pays A. If each transaction locks its sender first, both get stuck. Locking the lower account ID first removes the cycle. Spanner uses wound-wait for read-write transactions. InnoDB at REPEATABLE READ lets two bookings take compatible gap locks with <code>SELECT ... FOR UPDATE</code> on the same empty range. They deadlock when each tries to INSERT into the gap the other locked.`,
      section: "two-phase-locking",
    },

    // --- ssi ---
    {
      id: "serializable-snapshot-isolation",
      term: "Serializable snapshot isolation (SSI)",
      def: `Serializable snapshot isolation (SSI) is the <strong>optimistic</strong> route to serializability, built on snapshot isolation. Transactions read from snapshots without blocking, and the database tracks what each one read. At commit it can abort a read-write transaction if a concurrent transaction committed a change to its <strong>premise</strong>, the data it based its decision on.`,
      problem: `Two-phase locking and serial execution made serializability costly. Snapshot isolation was fast but still allowed write skew.`,
      why: `SSI checks for two kinds of conflicts. With <strong>stale MVCC reads</strong>, a write the reader skipped because of its snapshot has since committed. For <strong>writes that affect prior reads</strong>, writers check SIREAD marks and notify readers. Waiting until commit avoids needless aborts. A reader might turn out to be read-only, or the conflicting writer might abort or not have committed yet.<br><br>PostgreSQL aborts on "dangerous structures": two consecutive read-write antidependencies among concurrent transactions. In each dependency, a reader missed a concurrent writer's change. PostgreSQL doesn't wait for proof of a cycle, so some aborts are false positives. SQLSTATE 40001 can come before COMMIT, and the app must retry the whole transaction.<br><br>More contention means more aborts, and long read-write transactions are likely to conflict. A missing index can force a sequential scan that takes a SIREAD lock on the whole relation and causes more aborts. Only transactions running at SERIALIZABLE are protected. For long reports, <code>SERIALIZABLE READ ONLY DEFERRABLE</code> waits for a snapshot that can never be aborted.`,
      ex: `Cahill, Röhm and Fekete described SSI in 2008. PostgreSQL has used it for SERIALIZABLE since 9.1 in 2011. Ports and Grittner describe the implementation (VLDB 2012). FoundationDB and CockroachDB use related optimistic schemes based on MVCC, rather than SSI itself. DDIA calls FoundationDB's algorithm similar to SSI. In 2020, Jepsen reported a bug that let G2-item anomalies through PostgreSQL 12.3's SERIALIZABLE. The next minor release fixed it. Even mature implementations benefit from tests that deliberately try to break them.`,
      section: "ssi",
    },
    {
      id: "optimistic-vs-pessimistic-concurrency",
      term: "Optimistic vs pessimistic concurrency",
      def: `<strong>Pessimistic</strong> control waits whenever something <em>might</em> conflict. <strong>Optimistic</strong> control proceeds without waiting, checks at the end, then aborts and retries if it finds a conflict.`,
      problem: `Locking up front makes transactions wait even when conflicts are rare. Checking at the end wastes work when conflicts are common.`,
      why: `When conflicts are rare and there's spare capacity, optimistic control wins. It avoids waits, keeps latency predictable, and never blocks read-only work. When conflicts are common, optimism loses: many transactions abort. Near maximum throughput, retries add load and can make overload worse. Pessimistic control degrades more gently, but you pay in queues, longer waits for the slowest requests and deadlocks. With either approach, commutative operations such as increments need not count as conflicts: the order doesn't change the result. That lowers contention.`,
      ex: `Pessimistic examples include two-phase locking (2PL), explicit FOR UPDATE and, at the extreme, serial execution. Optimistic examples include SSI, compare-and-set and classic optimistic concurrency control (OCC) from Kung and Robinson in 1981.<br><br>Say thousands of buyers hit the same inventory row in a flash sale. Under SSI, most transactions abort and retry. Under 2PL, they queue on the lock. A better fix in either case is one conditional decrement: <code>UPDATE items SET stock = stock - 1 WHERE id = 7 AND stock &gt; 0</code>. It holds the row lock only briefly. Other optimistic designs include Kubernetes resourceVersion and DynamoDB conditional writes. <code>git push</code> also rejects a non-fast-forward until you fetch and rebase.`,
      section: "ssi",
    },
  ],

  // ------------------------------------------------------------------
  // CHEATSHEET
  // ------------------------------------------------------------------
  cheatsheet: [
    {
      title: "Which anomalies does each isolation level prevent?",
      type: "table",
      headers: ["Level", "Dirty write", "Dirty read", "Read skew", "Lost update", "Write skew", "Phantom (read-only query)"],
      rows: [
        ["Read uncommitted", "prevented", "possible", "possible", "possible", "possible", "possible"],
        ["Read committed", "prevented", "prevented", "possible", "possible", "possible", "possible"],
        ["Snapshot isolation", "prevented", "prevented", "prevented", "depends on the database*", "possible", "prevented"],
        ["Serializable", "prevented", "prevented", "prevented", "prevented", "prevented", "prevented"],
      ],
      note: "* PostgreSQL REPEATABLE READ, Oracle SERIALIZABLE and SQL Server SNAPSHOT detect lost updates automatically. MySQL InnoDB REPEATABLE READ does not. A lost update can happen when two app requests read the same value, each change it and then write it back. That's an application read-modify-write race. A single atomic <code>UPDATE ... SET n = n + 1</code> is safe even at read committed. If a phantom changes a check a transaction based its write on, that's write skew. Only serializable isolation, a constraint or a materialized conflict stops it. Vendor names don't always match these rows. See \"Names that lie\".",
    },
    {
      title: "Anomaly names across sources (ANSI SQL-92 and Berenson et al. 1995)",
      type: "table",
      headers: [`<span style="white-space:nowrap">Code</span>`, "Name", "One-line example", "Weakest level that prevents it"],
      rows: [
        [`<span style="white-space:nowrap">P0</span>`, "Dirty write", "Listing goes to Bob, invoice to Alice", "Read uncommitted (row write locks)"],
        [`<span style="white-space:nowrap">P1</span>`, "Dirty read", "Phone app shows an uncommitted $400 that is later rolled back", "Read committed"],
        [`<span style="white-space:nowrap">P2</span>`, "Non-repeatable (fuzzy) read", "Reading one row again gives a different committed value", "Snapshot isolation (ANSI: repeatable read)"],
        [`<span style="white-space:nowrap">A5A</span>`, "Read skew", "$500 + $400 = $900 in the middle of a transfer", "Snapshot isolation"],
        [`<span style="white-space:nowrap">P3</span>`, "Phantom", "Re-run a range query and new rows appear", "Snapshot isolation for read-only queries. Use serializable isolation if a write depends on the result."],
        [`<span style="white-space:nowrap">P4</span>`, "Lost update", "Two likes become one", "Snapshot isolation with automatic detection (not MySQL REPEATABLE READ), or explicit fixes"],
        [`<span style="white-space:nowrap">A5B</span>`, "Write skew", "Both doctors go off call. Nobody is left.", "Serializable"],
      ],
      note: "P1 to P3 are the anomalies defined by ANSI. Berenson et al. added P0, P4, A5A and A5B and showed that ANSI's wording is ambiguous. DDIA's \"phantom\" covers more than P3. It includes any write that changes the result of a search another transaction acted on.",
    },
    {
      title: "Default isolation by database",
      type: "table",
      headers: ["Database", "Default level", "How the default works", "Other levels and caveats"],
      rows: [
        ["PostgreSQL", "Read committed", "Multi-version concurrency control (MVCC) gives each statement a new snapshot. After waiting, a single UPDATE rechecks the newest row version.", "REPEATABLE READ uses snapshot isolation and detects lost updates. Since 9.1, SERIALIZABLE uses serializable snapshot isolation (SSI)."],
        ["MySQL InnoDB", "Repeatable read", "Plain SELECTs read a snapshot. Locking reads, UPDATE and DELETE use the latest committed rows. Lost updates aren't detected.", "SERIALIZABLE uses two-phase locking (2PL) with next-key locks. Plain SELECTs take locks when autocommit is off."],
        ["Oracle", "Read committed", "Oracle rebuilds a consistent view for each statement from undo records.", "SERIALIZABLE is snapshot isolation: it allows write skew and returns ORA-08177 on write conflicts."],
        ["SQL Server", "Read committed (locking)", "Uses short shared read locks unless READ_COMMITTED_SNAPSHOT is on. Azure SQL Database enables that option by default.", "SNAPSHOT is snapshot isolation. SERIALIZABLE uses two-phase locking with key-range locks."],
        ["CockroachDB", "Serializable", "Uses optimistic, timestamp-based MVCC. Clients retry SQLSTATE 40001.", "READ COMMITTED has been an option since 2024."],
        ["Google Spanner", "Serializable (external consistency)", "Read-write transactions use two-phase locking with wound-wait and get TrueTime commit timestamps. Read-only transactions use a lock-free snapshot.", "External consistency means strict serializability: serializability plus real-time order."],
        ["SQLite", "Serializable", "Only one writer can work on the database at a time. In write-ahead log (WAL) mode, readers keep a snapshot while the writer works.", "Write concurrency is limited: competing writers get SQLITE_BUSY."],
        ["MongoDB (multi-document transactions)", "Snapshot isolation", "Reads use a snapshot. A write conflict aborts the transaction with a transient error, which the driver's callback API retries.", "There's no serializable level. Single-document writes are atomic on their own."],
      ],
      note: "Check your current isolation level with <code>SHOW transaction_isolation;</code> in PostgreSQL or <code>SELECT @@transaction_isolation;</code> in MySQL 8.",
    },
    {
      title: "Names that lie",
      type: "list",
      items: [
        "<strong>Oracle SERIALIZABLE</strong> is snapshot isolation and allows write skew. Oracle's default READ COMMITTED really is read committed.",
        "<strong>PostgreSQL REPEATABLE READ</strong> is snapshot isolation. It detects lost updates and prevents P3 phantom reads, which ANSI doesn't require. It still allows write skew.",
        "<strong>MySQL REPEATABLE READ</strong> uses snapshot reads without lost-update detection. Locking reads and UPDATEs see the latest committed data. Mixing the two styles can show you a state no single snapshot contains.",
        "<strong>DB2 REPEATABLE READ</strong> is serializable because it locks everything a query touches. DB2 calls the ANSI repeatable-read equivalent \"read stability\".",
        "<strong>SQL Server SNAPSHOT</strong> is snapshot isolation. <strong>READ_COMMITTED_SNAPSHOT</strong> is an option that uses MVCC for read committed, not a separate isolation level.",
        "<strong>Cassandra \"lightweight transactions\"</strong> use Paxos for compare-and-set within one partition. They don't provide multi-object transactions.",
        "<strong>\"ACID compliant\"</strong> says nothing about the isolation level. Ask which anomalies remain.",
      ],
    },
    {
      title: "The smallest fix for each anomaly",
      type: "table",
      headers: ["Anomaly", "Minimal fix", "Example or caveat"],
      rows: [
        ["Dirty read", "Read committed", "Every mainstream default already prevents dirty reads"],
        ["Dirty write", "Read committed holds row write locks until commit", "Even read uncommitted prevents dirty writes in practice"],
        ["Read skew", "Snapshot isolation uses one snapshot per transaction", "For consistent backups and reports, see <code>pg_dump</code> and <code>mysqldump --single-transaction</code>."],
        ["Lost update", "Use an atomic UPDATE, SELECT ... FOR UPDATE, compare-and-set (CAS) on a version column, or automatic detection under snapshot isolation.", "PostgreSQL REPEATABLE READ, Oracle SERIALIZABLE and SQL Server SNAPSHOT detect lost updates. MySQL REPEATABLE READ doesn't."],
        ["Write skew when the rows you check exist", "Lock every row the decision depends on with FOR UPDATE, or use SERIALIZABLE.", "For on-call doctors, use <code>SELECT * ... FOR UPDATE</code> and count in the app. PostgreSQL rejects FOR UPDATE with COUNT(*)."],
        ["Write skew from a phantom (the check finds no rows)", "Use a UNIQUE or EXCLUDE constraint, materialized conflict rows, or SERIALIZABLE.", "FOR UPDATE on an empty result locks nothing in PostgreSQL and Oracle"],
      ],
    },
    {
      title: "Check-then-act checklist",
      type: "list",
      items: [
        "<strong>1.</strong> What did I read to decide this write was safe? That's the premise.",
        "<strong>2.</strong> Can a concurrent transaction change that answer before I commit?",
        "<strong>3.</strong> Do the rows I checked exist? If so, lock them with FOR UPDATE. If not, use a constraint, materialized rows or SERIALIZABLE.",
        "<strong>4.</strong> Can I combine the read and write into one atomic UPDATE? Put the check in WHERE and check how many rows changed.",
        "<strong>5.</strong> Do I make the final check inside the transaction, on the authoritative copy instead of a replica or cache?",
      ],
    },
    {
      title: "Preventing lost updates",
      type: "list",
      items: [
        "<strong>Atomic operation</strong>: use <code>UPDATE counters SET n = n + 1 WHERE id = ?</code>, MongoDB <code>$inc</code> or Redis <code>INCR</code>. In PostgreSQL it's safe even at READ COMMITTED. The second writer waits for the row lock, then applies the update to the newest version.",
        "<strong>Conditional atomic update</strong>: run <code>UPDATE accounts SET balance = balance - 80 WHERE id = ? AND balance &gt;= 80</code>. Then check the affected-row count. If it's 0, the database refused the update.",
        "<strong>Explicit lock</strong>: lock with <code>SELECT ... FOR UPDATE</code>, check the rules in the app, write, then commit. Use it for logic that won't fit in one statement, such as checking a game move. If one code path skips the lock, the race is back.",
        "<strong>Compare-and-set (CAS)</strong>: run <code>UPDATE ... SET ..., version = 8 WHERE id = ? AND version = 7</code>. If 0 rows change, re-read and retry. A version column is cheaper to compare and avoids the ABA problem: a value can change and then change back.",
        "<strong>Compare-and-set outside SQL</strong>: HTTP uses <code>ETag</code> with <code>If-Match</code> (412 Precondition Failed). Kubernetes uses <code>resourceVersion</code> (409 Conflict). DynamoDB has condition expressions, and JPA has <code>@Version</code>.",
        "<strong>Automatic detection</strong>: PostgreSQL REPEATABLE READ, Oracle SERIALIZABLE (ORA-08177) and SQL Server SNAPSHOT abort the second writer. MySQL REPEATABLE READ doesn't. There are no special code paths to remember, but the app must retry.",
        "<strong>Replicated data</strong>: locks and compare-and-set assume one up-to-date copy. Multi-leader and leaderless stores using last-write-wins still lose updates (Chapter 5). Keep and merge siblings, meaning competing versions, or use conflict-free replicated data type (CRDT) counters.",
      ],
    },
    {
      title: "Lost-update defenses compared",
      type: "table",
      headers: ["Technique", "Who waits or retries", "What the app must do", "Handles complex logic?", "Works with multi-leader or leaderless replicas?"],
      rows: [
        ["Atomic operation", "Second writer waits briefly for the row lock", "Low: run one statement", "No, the logic must fit in one operation", "Only if order doesn't matter (commutative), as with CRDT counters"],
        ["SELECT ... FOR UPDATE", "Second transaction waits for the first to finish", "High: every code path must take the lock", "Yes", "No, the lock lives on one copy"],
        ["Compare-and-set (version column)", "The writer whose version check fails re-reads and retries", "Medium: check how many rows changed and retry if needed", "Yes", "No, it needs one authoritative copy"],
        ["Automatic detection under snapshot isolation (SI)", "The losing writer aborts and retries", "Low: add a retry loop", "Yes", "No"],
        ["Serializable isolation", "One transaction waits with two-phase locking (2PL) or aborts with serializable snapshot isolation (SSI)", "Low: add a retry loop", "Yes, and it covers write skew too", "Only with one copy or consensus replication, as in Spanner and CockroachDB"],
      ],
    },
    {
      title: "Three ways to get serializable isolation",
      type: "table",
      headers: ["", "Actual serial execution", "Two-phase locking (2PL)", "Serializable snapshot isolation (SSI)"],
      rows: [
        [`<span style="white-space:nowrap">Strategy</span>`, "One transaction at a time on one thread per partition", "Pessimistic: hold shared (S) read locks and exclusive (X) write locks until commit. Use index-range locks to stop phantoms.", "Optimistic: run on a snapshot and track reads. Abort at commit if a read the decision depended on went stale."],
        [`<span style="white-space:nowrap">Reads block writes?</span>`, "No concurrent work to block", "Yes, and writes block reads", "No. SIREAD marks flag conflicts without blocking."],
        [`<span style="white-space:nowrap">Deadlocks?</span>`, "No", "Yes, often. The database aborts one transaction to break the deadlock.", "No read-lock deadlocks. Read-write conflicts can cause aborts, but row write locks still exist."],
        [`<span style="white-space:nowrap">Conflict handling</span>`, "No concurrent work to conflict", "Wait for the lock. On deadlock, the database aborts one transaction (PostgreSQL 40P01, MySQL 1213).", "The database aborts at commit or sometimes earlier (SQLSTATE 40001). The app retries."],
        [`<span style="white-space:nowrap">Latency</span>`, "Low and predictable while every transaction is short", "The slowest requests get unpredictable when many transactions compete for locks", "Predictable. Read-only work never waits."],
        [`<span style="white-space:nowrap">Scaling</span>`, "One core per partition. Cross-partition transactions are slow: VoltDB reported about 1,000 cross-partition writes per second.", "Uses many cores, but lock waits limit throughput", "Uses many cores. FoundationDB spreads conflict detection across machines."],
        [`<span style="white-space:nowrap">Sensitive to</span>`, "Slow transactions", "Slow transactions and heavily used rows", "Long read-write transactions and frequent conflicts"],
        [`<span style="white-space:nowrap">Best for</span>`, "Short, fast transactions sent as stored procedures. The data should fit in memory and split cleanly into partitions.", "Frequent conflicts, when waiting wastes less work than repeatedly aborting", "Read-heavy or low-contention online transaction processing (OLTP) with spare capacity"],
        [`<span style="white-space:nowrap">Examples</span>`, "VoltDB, Redis (MULTI/EXEC, Lua), Datomic transactor", "MySQL InnoDB SERIALIZABLE, SQL Server SERIALIZABLE, Spanner read-write transactions", "PostgreSQL 9.1+ SERIALIZABLE. FoundationDB and CockroachDB use related optimistic schemes."],
      ],
    },
    {
      title: "Which shared and exclusive locks can coexist? (2PL)",
      type: "table",
      headers: ["Lock another transaction holds", "Request a shared lock (S) to read", "Request an exclusive lock (X) to write"],
      rows: [
        ["None", "Granted", "Granted"],
        ["S (shared)", "Granted", "Wait"],
        ["X (exclusive)", "Wait", "Wait"],
      ],
      note: "Reading and then writing upgrades a shared lock to an exclusive one. If two transactions both read a row and then try to update it, each waits for the other's shared lock. That's the classic two-phase locking (2PL) deadlock. Under MVCC snapshot isolation, plain reads take no locks. FOR UPDATE and FOR SHARE still do.",
    },
    {
      title: "Locking reads on missing rows (the phantom test)",
      type: "table",
      headers: ["Database and level", "Locking read that matches no rows", "Concurrent INSERT into that range"],
      rows: [
        ["PostgreSQL, any level", "Locks nothing", "The INSERT proceeds, so the phantom can slip through. Use a constraint or SERIALIZABLE."],
        ["Oracle, any level", "Locks nothing", "The INSERT proceeds"],
        ["MySQL InnoDB, REPEATABLE READ or SERIALIZABLE", "Takes next-key or gap locks on the scanned index range", "The INSERT waits. Two bookings often deadlock, so the database aborts one."],
        ["MySQL InnoDB, READ COMMITTED", "No gap locks for searches", "The INSERT proceeds"],
        ["SQL Server, SERIALIZABLE (or HOLDLOCK)", "Takes key-range locks", "The INSERT waits until the reader's transaction ends"],
      ],
      note: "When discussing phantoms, name the database. Constraints such as UNIQUE or PostgreSQL EXCLUDE apply at every level. An INSERT that would conflict waits for the first transaction, then fails if it committed.",
    },
    {
      title: "Safe retry rules",
      type: "list",
      items: [
        "Retry only <strong>transient</strong> errors, such as failover or a connection reset. For PostgreSQL, retry 40001 for serialization failure and 40P01 for deadlock. For MySQL, retry 1213 for deadlock and 1205 for lock wait timeout. For Oracle, retry ORA-08177 and ORA-00060.",
        "<strong>ROLLBACK, then retry the whole transaction</strong> from BEGIN. Redo the reads and decisions, not just the statement that failed. PostgreSQL rejects further statements after an error until ROLLBACK. InnoDB rolls back only the failed statement on a lock wait timeout unless <code>innodb_rollback_on_timeout</code> is on. On deadlock, it rolls back the whole transaction.",
        "Increase the wait exponentially <strong>with jitter</strong>, meaning some randomness in the delay. Cap the delay and set a retry budget, a maximum number of attempts, so retries don't add to overload.",
        "If COMMIT times out or the connection resets, you don't know the outcome. Save a client-generated <strong>idempotency key</strong> with a UNIQUE constraint in the same transaction. A duplicate key means \"already done, return the saved result\".",
        "Don't retry <strong>permanent</strong> errors like 23514 (check violation) or bad input. Don't retry 23505 (unique violation) unless it comes from your own idempotency key.",
        "Keep <strong>external side effects</strong> like sending email, calling payment APIs and publishing messages out of the transaction. Send them after commit through an outbox, or make them safe to repeat too.",
        "Don't count on the ORM to retry. Rails's ActiveRecord and Django raise an exception when a transaction aborts.",
      ],
    },
    {
      title: "What \"committed\" means: the durability ladder",
      type: "table",
      headers: ["Rung", "Survives", "Cost per commit", "Examples"],
      rows: [
        ["Confirms commit before flushing to disk (fsync)", "A crash can lose the latest commits, or everything if persistence is off", "Lowest latency", "Redis with persistence off. MySQL <code>innodb_flush_log_at_trx_commit</code> 0 or 2 and PostgreSQL <code>synchronous_commit = off</code> risk up to about a second of commits."],
        ["Flushes the local write-ahead log (WAL) with fsync", "A process crash or power loss, if the disk honors fsync", "One fsync, which group commit shares among transactions", "PostgreSQL and MySQL defaults, or Redis <code>appendfsync always</code>"],
        ["Copies data to followers before confirming commit", "Loss of one machine", "A network round trip", "PostgreSQL synchronous standbys, MySQL semi-synchronous replication, MongoDB <code>w: \"majority\"</code>"],
        ["Copies data across regions before confirming commit", "Loss of a data center or region", "A cross-region round trip (tens of milliseconds or more)", "Spanner and CockroachDB multi-region configurations"],
      ],
      note: "Every rung is vulnerable to failures that hit several copies together, to fsync bugs like PostgreSQL's 2018 fsyncgate, and to bad storage media. In Google's fleet, 30 to 80 percent of SSDs developed bad blocks within four years. Backups are part of durability.",
    },
    {
      title: "Easily confused terms",
      type: "table",
      headers: ["Term", "Often confused with", "The difference"],
      rows: [
        ["Two-phase locking (2PL)", "Two-phase commit (2PC)", "2PL controls concurrency inside one database. 2PC makes a commit across nodes atomic (Chapter 9). Spanner uses both."],
        ["Serializable", "Linearizable", "Serializable transactions behave as if they ran one at a time, in some order that needn't match real time. With linearizability, reads of a single object see the latest write in real time. Both together give strict serializability."],
        ["Atomicity (ACID)", "Atomic instructions / atomic operations", "ACID atomicity undoes a failed transaction's writes. Atomic CPU instructions keep other threads from seeing a half-done operation. That's isolation in ACID terms."],
        [`<span style="white-space:nowrap">Consistency</span> (ACID)`, "Eventual consistency, consistent hashing, CAP consistency", "ACID consistency means the app's rules (invariants) hold. Eventual consistency means replicas converge (Chapter 5). Consistent hashing is about partition placement (Chapter 6). CAP consistency means linearizability (Chapter 9)."],
        ["Snapshot isolation", "Serializable", "Snapshot isolation (SI) allows write skew. Serializable isolation doesn't. Oracle's SERIALIZABLE is snapshot isolation."],
        ["Dirty write", "Lost update", "A dirty write overwrites uncommitted data, which every level prevents. A lost update overwrites committed data based on a stale read. It can still happen at read committed."],
        ["Lost update", "Write skew", "In a lost update, two transactions read, change and write the same object. In write skew they write different objects based on the same check. Row-level conflict detection only catches the first case."],
      ],
    },
    {
      title: "MVCC visibility rule",
      type: "note",
      body: `<p>A snapshot records which transactions were <strong>in progress</strong> when the database took it. To see a row version, the snapshot must include its creator's changes and exclude any deletion. The test is:</p>
<span class="formula">creator committed AND creator not in the in-progress list AND creator started before the snapshot (lower txid)<br>AND (no deleter OR the deleter fails the same test)</span>
<p>Writes by aborted transactions are never visible. An UPDATE marks the old version deleted and creates a new one. Read committed takes a new snapshot for each statement. Snapshot isolation keeps one for the whole transaction. In PostgreSQL the rule is the same, but the database assigns a transaction ID (txid) at the first write. It takes the snapshot at the first statement.</p>`,
    },
    {
      title: "Numbers and dates to remember",
      type: "list",
      items: [
        "<strong>1975:</strong> IBM System R's transaction model appears. Most SQL databases still follow it. <strong>1976:</strong> Eswaran et al. describe two-phase locking (2PL) and predicate locks.",
        "<strong>1981:</strong> Kung and Robinson describe optimistic concurrency control. <strong>1983:</strong> Härder and Reuter coin ACID.",
        "<strong>1995:</strong> Berenson et al. define snapshot isolation and P0, P4, A5A and A5B. <strong>1997:</strong> Fox, Brewer et al. coin BASE.",
        "<strong>2008:</strong> Cahill, Röhm and Fekete describe serializable snapshot isolation (SSI). <strong>2011:</strong> PostgreSQL 9.1 implements SERIALIZABLE as SSI.",
        "<strong>2018:</strong> MongoDB 4.0 adds multi-document transactions, with sharded clusters supported in 4.2 (2019). DynamoDB adds transactions in November 2018.",
        "PostgreSQL's <code>deadlock_timeout</code> defaults to 1 s. InnoDB's <code>innodb_lock_wait_timeout</code> defaults to 50 s.",
        "PostgreSQL uses 32-bit transaction IDs (txids). VACUUM must freeze old rows before about 2 billion transactions pass. Otherwise PostgreSQL stops accepting writes to protect itself from ID wraparound.",
        "VoltDB reports about 1,000 cross-partition writes per second, a figure DDIA cites. That's orders of magnitude below its single-partition throughput.",
        "Stripe keeps idempotency keys for at least 24 hours. FoundationDB limits transactions to about 5 seconds. MongoDB transactions time out after 60 seconds by default.",
        "A DynamoDB transaction request can include up to 100 items, up from 25 until September 2022. Transactions cost twice the capacity of ordinary reads and writes.",
        "In March 2014, Flexcoin lost about 896 BTC to thousands of simultaneous transfer requests.",
      ],
    },
    {
      title: "Choosing a strategy for your application",
      type: "note",
      body: `<p style="margin-bottom:10px"><strong>Option 1: weak default plus targeted fixes.</strong> Stay at read committed or snapshot isolation, and protect each known hot spot. Use atomic or conditional UPDATEs for counters and balances, and FOR UPDATE where the logic is complex. Use UNIQUE or EXCLUDE constraints when duplicates aren't allowed. Save materialized rows for a last resort. This approach is fast and familiar, but you have to check every new code path. Miss a case and you get a silent bug.</p>
<p style="margin-bottom:10px"><strong>Option 2: SERIALIZABLE plus a retry wrapper.</strong> You no longer have to spot every race to get correct results. Retry the whole transaction on 40001 and 40P01, waiting longer between attempts (backoff). Keep read-write transactions short, run side effects after commit, and watch abort rates and hot rows. Run every relevant transaction at SERIALIZABLE. PostgreSQL's SSI protects serializable transactions only from each other. CockroachDB and Spanner default to serializable isolation.</p>
<p>Either way, <strong>serializable is not linearizable</strong>: it doesn't promise you'll see the latest committed write in real time (<a href="#/ch9/concepts/serializability-vs-linearizability">Chapter 9</a>).</p>`,
    },
  ],

  // ------------------------------------------------------------------
  // INTERVIEW (grouped by deep-dive section, in teaching order)
  // ------------------------------------------------------------------
  interview: [
    // --- why-transactions ---
    {
      id: "q-multi-object-need",
      q: "Many NoSQL stores guarantee atomicity only for a single key or document. When is that enough, and when do you need multi-object transactions?",
      diff: "medium",
      section: "why-transactions",
      a: `<p><strong>Start from the invariant, not the product.</strong> Single-object atomicity is enough when every user action changes exactly one object: a cart stored as one document, a profile, an append-only event row, a counter bumped with <code>INCR</code>. Nearly every storage engine gives you that much. A write to one row, key or document is all-or-nothing and isolated, using a log for crash recovery and a lock per object. Many engines also add single-object atomic operations such as increment and compare-and-set.</p>
<p><strong>You need multi-object transactions when an invariant spans objects:</strong></p>
<ul>
<li><strong>References</strong>: an order and its line items, or any foreign key. A partial write leaves orphans or dangling pointers.</li>
<li><strong>Denormalized copies</strong>: a message and the recipient's unread counter, a post and its author's post count. A crash between the writes leaves them disagreeing forever, and a concurrent reader can see one without the other.</li>
<li><strong>Secondary indexes</strong>: the index entry and the record are separate objects. Some indexes are maintained asynchronously. DynamoDB's global secondary indexes, for example, are eventually consistent. In that case, a query can briefly find a record through one path and not another.</li>
<li><strong>Moves</strong>: a debit and a credit, a stock decrement and an order insert.</li>
</ul>
<p><strong>Without them, the application carries the burden.</strong> It has four tools. Put everything that must change together into one document. Make writes idempotent, so a half-applied batch can be replayed. Derive secondary data asynchronously from a change stream and accept that it will be stale (Chapter 11). Or chain local transactions with compensating actions, which gives up isolation between the steps.</p>
<p>Then name the cost that early NoSQL systems were avoiding. In a partitioned store, a transaction that spans partitions needs coordination on every commit, which is Chapter 9's two-phase commit. That's why many early NoSQL systems left transactions out. The trend has reversed: MongoDB (4.0, 2018) and DynamoDB (2018) added multi-document and multi-item transactions. So today the sharper question is which isolation level you get, and at what latency.</p>`,
      followups: [
        "How would you keep an unread counter consistent with the messages it counts, without a transaction?",
        "Is DynamoDB's BatchWriteItem a transaction?",
        "What do compensating actions give up compared with a real transaction?",
        "Why did many early NoSQL systems leave multi-object transactions out?",
      ],
      pitfalls: [
        "Saying \"NoSQL doesn't need transactions\" without naming the invariant at risk",
        "Treating a batch or multi-put API as all-or-nothing (BatchWriteItem can return UnprocessedItems)",
        "Calling single-object compare-and-set or \"lightweight transactions\" a transaction",
        "Forgetting that a secondary index is a second object that must stay in step",
      ],
    },

    // --- acid-unpacked ---
    {
      id: "q01",
      q: "What does ACID really mean?",
      diff: "medium",
      section: "acid-unpacked",
      a: `<p>ACID (Härder and Reuter, 1983) is a label for four safety guarantees of a transaction, and each one promises less than its name suggests. On its own, the label tells you little about how a database behaves under concurrency.</p>
<ul>
<li><strong>Atomicity, better called abortability.</strong> Say a fault hits after some of a transaction's writes: a crash, a network failure, a full disk or a constraint violation. The database aborts the transaction and discards all of those writes. Atomicity is about failures, <em>not</em> concurrency. The payoff is that after an abort nothing has changed, so a retry is safe. That holds only if you know it aborted, because a COMMIT that times out has an unknown outcome.</li>
<li><strong>Consistency is the application's invariants.</strong> Examples are credits equal debits, or at least one doctor on call. The database enforces only what you declare: NOT NULL, UNIQUE, foreign keys, CHECK. Everything else depends on correct transaction code running under enough isolation. So consistency is a property of the application, not the database. The word also has four meanings to keep apart. In ACID it means invariants. Eventual consistency means replicas converge. Consistent hashing is about where data is placed. CAP's C means linearizability.</li>
<li><strong>Isolation: concurrent transactions shouldn't interfere.</strong> The ideal is serializability, but the defaults are weaker. PostgreSQL, Oracle and SQL Server default to read committed, and MySQL to repeatable read. Oracle's SERIALIZABLE is really snapshot isolation. Each level is defined by the anomalies it still allows.</li>
<li><strong>Durability reduces the risk of losing committed data. It never eliminates it.</strong> Databases get it from a write-ahead log that is fsynced before the commit is acknowledged, from replication to other nodes, or from both. It still fails in known ways: mishandled fsync errors (PostgreSQL's 2018 "fsyncgate"), SSD bad blocks, asynchronous replicas losing acknowledged writes on failover, and correlated faults. Backups are part of the story.</li>
</ul>
<p>A strong close: "When a vendor says ACID, I ask which isolation level it runs at and which anomalies that allows. I also ask what <em>committed</em> means: fsynced locally, or replicated to how many nodes?"</p>
<p>BASE (Basically Available, Soft state, Eventual consistency) is the counter-slogan, and it's even vaguer. It mostly means "not ACID".</p>`,
      followups: [
        "Which isolation level does your database default to, and which anomalies does that allow?",
        "What does BASE mean, and is it really the opposite of ACID?",
        "If atomicity isn't about concurrency, what stops two concurrent withdrawals from overdrawing an account?",
        "What would it take for a commit to survive the loss of a whole data center?",
      ],
      pitfalls: [
        "Equating the C in ACID with CAP consistency",
        "Thinking ACID implies serializable isolation",
        "Saying atomicity protects against concurrent access",
        "Claiming committed data can never be lost",
      ],
    },

    // --- aborts-and-retries ---
    {
      id: "q-commit-outcome-unknown",
      q: "A client's COMMIT times out. Did the transaction commit? How do you make retries safe?",
      diff: "medium",
      section: "aborts-and-retries",
      a: `<p><strong>You can't tell.</strong> The timeout may have hit before the COMMIT reached the database, in which case nothing happened. Or it may have hit after the commit record was durably written but before the acknowledgement arrived, in which case everything happened. Atomicity makes each attempt all-or-nothing. It says nothing about two attempts with the same intent. A blind retry after a lost acknowledgement runs the transfer twice, and both runs are perfectly valid transactions.</p>
<p><strong>The fix is to make the operation idempotent</strong>, so running it twice has the same effect as running it once:</p>
<ul>
<li>The client generates a request id <strong>once per user intent</strong>, not per attempt, and sends the same id on every retry.</li>
<li>The server writes that id <strong>inside the same transaction</strong> as the business writes, under a UNIQUE constraint. Ideally it stores the response alongside, for example in a <code>processed_requests</code> table. A retry then hits the constraint, and the server returns the saved result: "already done". If the id were recorded in a separate transaction, a crash between the two writes would recreate the original problem.</li>
<li>The same id with a different payload is a client bug, so reject it. Keep ids for longer than any client keeps retrying. Stripe keeps <code>Idempotency-Key</code>s for at least 24 hours, and it rejects a reused key with different parameters.</li>
<li>Alternatively, query the outcome by request id before retrying.</li>
</ul>
<p><strong>Retry hygiene:</strong> retry only transient errors, such as timeouts, connection resets, PostgreSQL 40001 and 40P01, and MySQL 1213. On such an error, ROLLBACK and re-run the whole transaction. Use capped exponential backoff with jitter.</p>
<p><strong>External side effects</strong> such as emails or third-party payment calls belong after the commit, via an outbox. Or they must carry their own idempotency key. An abort cannot unsend an email. Chapter 12's end-to-end operation IDs are the general form of this pattern.</p>`,
      followups: [
        "How long must idempotency keys be retained?",
        "What if a retry arrives with the same key but a different payload?",
        "How does this relate to exactly-once processing in stream processors?",
        "Why can't the database deduplicate retries for you?",
      ],
      pitfalls: [
        "Assuming a timeout means the transaction failed",
        "Generating the idempotency key on the server per attempt instead of once on the client",
        "Retrying permanent errors such as constraint violations",
        "Sending emails or calling payment APIs inside the transaction",
      ],
    },

    // --- read-committed ---
    {
      id: "q-isolation-ladder",
      q: "Walk me through the common isolation levels. Which anomalies does each prevent, how is each usually implemented, and what do real databases default to?",
      diff: "medium",
      section: "read-committed",
      a: `<p>Frame the answer by <strong>anomalies, not names</strong>, because vendors reuse the same names for different behavior.</p>
<ul>
<li><strong>Read uncommitted</strong> prevents dirty writes, using row write locks held until commit, but it allows dirty reads. It's rarely chosen on purpose. Most people meet it through SQL Server's <code>NOLOCK</code> hint.</li>
<li><strong>Read committed</strong> allows no dirty reads and no dirty writes. It uses row write locks, and it serves readers the last committed value. PostgreSQL and Oracle do that by taking a fresh MVCC snapshot per statement. DB2 and lock-based SQL Server use short read locks instead. It still allows read skew, lost updates and write skew.</li>
<li><strong>Snapshot isolation</strong> takes one MVCC snapshot per transaction, so readers and writers don't block each other. The name varies: it's REPEATABLE READ in PostgreSQL and MySQL, SERIALIZABLE in Oracle, and SNAPSHOT in SQL Server. It prevents read skew, and it prevents phantoms in read-only queries. Lost-update detection depends on the product. PostgreSQL, Oracle and SQL Server abort the second writer. MySQL doesn't. It still allows write skew.</li>
<li><strong>Serializable</strong> gives the same result as some serial order of the transactions. There are three ways to implement it. Actual serial execution is used by VoltDB and Redis. Two-phase locking with index-range locks is used by MySQL InnoDB and SQL Server at SERIALIZABLE. SSI is used by PostgreSQL.</li>
</ul>
<p><strong>Defaults:</strong> PostgreSQL, Oracle and SQL Server use read committed. MySQL InnoDB uses repeatable read. CockroachDB uses serializable.</p>
<p>Close with the practical point. Labels differ by vendor, so test the behavior you rely on with Hermitage-style concurrent test cases. Know which anomalies your code is exposed to. Then either protect each hot spot explicitly, or run serializable with retries.</p>`,
      followups: [
        "Which isolation level does your production database actually run at, and how would you check?",
        "Which anomaly does snapshot isolation still allow, and how would you prevent it without SERIALIZABLE?",
        "Where do lost updates fit in this ladder?",
        "Why is serializable almost never the default?",
      ],
      pitfalls: [
        "Reciting the ANSI table as if every vendor implements it literally",
        "Saying REPEATABLE READ means the same thing in PostgreSQL and MySQL",
        "Assuming serializable is the default",
        "Forgetting that dirty writes are prevented even at the lowest level",
      ],
    },

    // --- snapshot-isolation ---
    {
      id: "q-read-phenomena",
      q: "What is the difference between a dirty read, a non-repeatable read and a phantom read?",
      diff: "easy",
      section: "snapshot-isolation",
      a: `<ul>
<li><strong>Dirty read (ANSI P1)</strong>: you see another transaction's <em>uncommitted</em> write. That write may still roll back, so you may act on data that never existed. Read committed and every stronger level prevent it.</li>
<li><strong>Non-repeatable or fuzzy read (P2)</strong>: you read a row, another transaction <em>commits</em> a change to it, and re-reading the same row gives a different value. DDIA generalizes this to <strong>read skew</strong>, which means reading different objects at different points in time. For example, Alice sees $500 + $400 = $900 in the middle of a transfer. Snapshot isolation prevents it.</li>
<li><strong>Phantom read (P3)</strong>: you run a range query, and another transaction inserts or deletes rows, or updates rows into or out of the range. Re-running the query then returns a different set of rows.</li>
</ul>
<p>A snapshot hides phantoms from <strong>read-only</strong> queries. That's why PostgreSQL's REPEATABLE READ shows no P3 phantom reads, even though the standard allows them at that level.</p>
<p>But suppose your decision to write depended on the range query. A concurrent insert then creates <strong>write skew</strong>, such as a double booking. Only serializable isolation, a constraint or a materialized conflict prevents that. Row locks can't lock rows that don't exist yet, which is why predicate and index-range locks exist.</p>`,
      followups: [
        "Does PostgreSQL's REPEATABLE READ allow phantom reads?",
        "How does MySQL InnoDB prevent phantoms for locking reads?",
        "Can an UPDATE, rather than an INSERT, cause a phantom?",
      ],
      pitfalls: [
        "Confusing a non-repeatable read with a dirty read (in a non-repeatable read the changed value was committed)",
        "Thinking phantoms come only from INSERTs",
        "Claiming row-level locks prevent phantoms",
      ],
    },
    {
      id: "q04",
      q: "How do MVCC and snapshot isolation work?",
      diff: "hard",
      section: "snapshot-isolation",
      a: `<p><strong>MVCC</strong> keeps several committed versions of each row so that different transactions can each read the database as of their own point in time. <strong>Snapshot isolation</strong> is MVCC plus a rule: a transaction reads only versions that were committed when its snapshot was taken.</p>
<p><strong>Mechanism (PostgreSQL-style, as in DDIA):</strong></p>
<ul>
<li>Every transaction has an increasing transaction id (txid). Each row version carries <code>xmin</code>, the txid that created it, and <code>xmax</code>, the txid that deleted it, if any.</li>
<li>A DELETE only sets <code>xmax</code>. An UPDATE sets <code>xmax</code> on the old version and inserts a new version whose <code>xmin</code> is the updater.</li>
<li>When the snapshot is taken, the database records which transactions are <strong>in progress</strong>.</li>
<li><strong>Visibility</strong>: a version is visible if its creator passes three checks. It committed, it is not in the in-progress list, and it started before the snapshot (a lower txid). The version's deleter, if there is one, must fail that same test. So writes by in-progress, later or aborted transactions are ignored. "xmin &lt;= my txid" on its own is wrong, because a lower txid may still be in progress, or may have aborted.</li>
</ul>
<p><strong>Locks:</strong> reads take none, so readers never block writers and writers never block readers. Writers still take row write locks. So two writers of the same row still serialize, and dirty writes remain impossible.</p>
<p><strong>Where old versions live:</strong> PostgreSQL keeps them in the table itself and removes them with VACUUM. Oracle and InnoDB update rows in place, reconstruct older versions from undo logs, and purge the undo later. That difference drives the operational trade-offs. PostgreSQL bloats when a long transaction holds VACUUM back. Oracle instead fails the long query with ORA-01555 "snapshot too old". MongoDB's WiredTiger engine is also MVCC-based.</p>
<p><strong>Read committed vs snapshot isolation:</strong> it's the same machinery. Read committed takes a new snapshot per statement. Snapshot isolation keeps one snapshot for the whole transaction.</p>
<p>One precise detail: PostgreSQL assigns a permanent txid only at a transaction's first write, and it takes the REPEATABLE READ snapshot at the first statement, not at BEGIN.</p>`,
      followups: [
        "What stops VACUUM from removing a dead row version, and what happens when it falls behind?",
        "What is transaction ID wraparound, and how does freezing prevent it?",
        "How do indexes cope with several versions of the same row?",
        "Does MVCC prevent lost updates or write skew?",
      ],
      pitfalls: [
        "Giving the visibility rule as \"xmin &lt;= my txid\" without the in-progress list",
        "Saying MVCC readers take shared locks",
        "Forgetting that writers still lock rows",
        "Assuming every engine keeps old versions in the table, as PostgreSQL does",
      ],
    },
    {
      id: "q-mvcc-long-transactions",
      q: "Explain how PostgreSQL implements snapshot isolation with MVCC, and what operational problems long-running transactions cause.",
      diff: "hard",
      section: "snapshot-isolation",
      a: `<p><strong>Mechanism.</strong> Every row version (tuple) carries <code>xmin</code>, the txid that created it, and <code>xmax</code>, the txid that deleted or replaced it. An UPDATE never overwrites in place. It sets <code>xmax</code> on the old tuple and writes a new tuple whose <code>xmin</code> is the updater.</p>
<p>A snapshot records the txid horizon and the list of transactions in progress when it was taken. A tuple is visible if its creator committed before the snapshot. That means the creator was not in progress, not later and not aborted. The tuple's deleter, if it has one, must not meet that test. At REPEATABLE READ one snapshot covers the whole transaction, taken at its first statement. At READ COMMITTED each statement gets a fresh one.</p>
<p>Reads take no locks. Writes still take row locks, so concurrent updates of one row serialize. PostgreSQL assigns a permanent txid only at a transaction's first write, and read-only transactions use virtual ids.</p>
<p><strong>Why long transactions hurt:</strong></p>
<ul>
<li><strong>Bloat.</strong> VACUUM may remove a dead tuple only when no snapshot can still see it. One long-running or "idle in transaction" session holds that horizon back for the whole database. Dead tuples pile up, so tables and indexes bloat, scans read more pages, and the cache fills with garbage.</li>
<li><strong>Replicas, too.</strong> With <code>hot_standby_feedback</code> on, a long query on a standby reports its snapshot to the primary and causes the same bloat there. With it off, the standby instead cancels queries that conflict with replayed cleanup.</li>
<li><strong>Wraparound.</strong> Txids are 32-bit, so VACUUM must freeze old tuples before about 2 billion transactions pass. If it can't, because of a long transaction or autovacuum falling behind, PostgreSQL first warns. Eventually it stops accepting writes until a VACUUM completes. Sentry's 2015 write-up of such an outage is a well-known example.</li>
</ul>
<p><strong>Contrast:</strong> Oracle and InnoDB update rows in place and keep old versions in undo logs. A long Oracle query whose undo has been overwritten fails with ORA-01555 "snapshot too old" instead of bloating the table. In InnoDB, a long transaction makes the undo history grow, which shows up as purge lag.</p>
<p><strong>Mitigations:</strong> set <code>idle_in_transaction_session_timeout</code> and <code>statement_timeout</code>. Keep OLTP transactions short. Run analytics on a replica or in a warehouse. Monitor the age of the oldest transaction (<code>xact_start</code> in <code>pg_stat_activity</code>, and <code>age(datfrozenxid)</code>) and autovacuum progress. Tune autovacuum per table for hot tables.</p>
<p>HOT updates skip new index entries when no indexed column changes and the page has room. They reduce the write amplification that Uber cited when it moved to MySQL in 2016.</p>`,
      followups: [
        "Why did Uber cite Postgres's MVCC design when it moved to MySQL in 2016?",
        "How does read committed use MVCC differently from repeatable read in Postgres?",
        "What is a HOT update and why does it help?",
        "Does snapshot isolation prevent write skew?",
      ],
      pitfalls: [
        "Saying MVCC readers take shared locks",
        "Forgetting that writers still lock rows (dirty writes are still prevented by locks)",
        "Claiming SI is serializable",
        "Describing visibility as simply \"xmin &lt;= my txid\" without the in-progress list",
      ],
    },
    {
      id: "q09",
      q: "Why is 'Repeatable Read' a misleading name?",
      diff: "medium",
      section: "snapshot-isolation",
      a: `<p>Because the name means different things in different databases. The SQL standard's levels are based on System R's 1975 definitions, so they predate snapshot isolation. They define each level only by the phenomena it forbids, and Berenson et al. showed in 1995 that those definitions are ambiguous.</p>
<p>In ANSI terms, the dirty read (P1) is forbidden from read committed up. The non-repeatable read (P2) is forbidden from repeatable read up. The phantom (P3) is forbidden only at serializable. Vendors then attached the name "repeatable read" to quite different behavior:</p>
<ul>
<li><strong>PostgreSQL REPEATABLE READ</strong>: snapshot isolation with lost-update detection. It prevents P3 phantom reads too, which is more than the standard requires, but it allows write skew.</li>
<li><strong>MySQL InnoDB REPEATABLE READ</strong>, which is the default: plain SELECTs read the transaction's snapshot. Locking reads (FOR UPDATE, FOR SHARE), UPDATE and DELETE act on the latest committed rows instead. So lost updates are not detected, and mixing the two read styles can show a state that no single snapshot contains. Next-key (gap) locks block phantoms only for locking reads.</li>
<li><strong>Oracle</strong>: its default READ COMMITTED is genuine read committed. The misnamed level is <strong>SERIALIZABLE</strong>, which is snapshot isolation and allows write skew.</li>
<li><strong>IBM DB2</strong>: "repeatable read" means serializable, because it locks everything a query touches. DB2's "read stability" is the equivalent of ANSI repeatable read.</li>
<li><strong>SQL Server</strong>: REPEATABLE READ is lock-based. Shared locks are held until commit, and phantoms are possible. SNAPSHOT is snapshot isolation. READ_COMMITTED_SNAPSHOT is a database option that makes read committed use row versions.</li>
</ul>
<p>The practical lesson: don't trust the label. Test the behaviors your code relies on with Hermitage-style concurrent cases. Open two sessions, script an interleaving, and check the outcome.</p>`,
      followups: [
        "Does PostgreSQL's REPEATABLE READ allow write skew?",
        "How would you demonstrate MySQL's missing lost-update detection with two terminal sessions?",
        "What did the Hermitage project find about Oracle's SERIALIZABLE?",
      ],
      pitfalls: [
        "Saying REPEATABLE READ means the same thing in PostgreSQL and MySQL",
        "Calling Oracle's READ COMMITTED misnamed (its SERIALIZABLE is the misnamed one)",
        "Treating the ANSI definitions as precise",
      ],
    },

    // --- lost-updates ---
    {
      id: "q06",
      q: "How do you prevent lost updates?",
      diff: "medium",
      section: "lost-updates",
      a: `<p>A lost update is a <strong>read-modify-write race</strong>. Two transactions read the same value, each computes a new one in application code, and the later write clobbers the earlier one. For example, both read 42 and both write 43. Read committed allows this, and so does MySQL's REPEATABLE READ. You have four options, roughly in order of preference:</p>
<ol>
<li><strong>Atomic operation</strong>: <code>UPDATE counters SET n = n + 1 WHERE id = ?</code>, MongoDB <code>$inc</code>, or Redis <code>INCR</code>. The application doesn't read the value at all. In PostgreSQL this is safe even at READ COMMITTED, because the second updater waits for the row lock and then re-evaluates against the newest version.</li>
<li><strong>Explicit lock</strong>: run <code>SELECT ... FOR UPDATE</code>, then validate and write. Use it when the logic is too complex for one statement, such as a multiplayer game move checked against the rules. The risk is a code path that forgets the lock.</li>
<li><strong>Compare-and-set with a version column</strong>: <code>UPDATE ... SET ..., version = 8 WHERE id = ? AND version = 7</code>. If 0 rows were updated, re-read and retry. A version number is cheaper than comparing contents, and it avoids the ABA problem, where a value changes and changes back so it looks untouched. The same idea appears as HTTP ETag/If-Match, Kubernetes resourceVersion, DynamoDB condition expressions and JPA <code>@Version</code>.</li>
<li><strong>Automatic detection</strong>: PostgreSQL REPEATABLE READ, Oracle SERIALIZABLE (ORA-08177) and SQL Server SNAPSHOT abort the second writer, and the application retries. MySQL REPEATABLE READ does not. The advantage is that there is no special code path to forget.</li>
</ol>
<p><strong>Replication caveat:</strong> locks and CAS assume a single up-to-date copy. In multi-leader or leaderless replication, concurrent writes land on different replicas. Many such systems default to last-write-wins, which loses updates by design. Instead, keep the conflicting versions (siblings) and merge them, or use commutative operations such as CRDT counters (Chapter 5).</p>
<p>The anti-pattern to name: <code>post.likes += 1; post.save()</code> in an ORM with no concurrency control.</p>`,
      followups: [
        "Which would you pick for a game move validated by complex rules?",
        "Why is a version column better than comparing the old contents?",
        "How do you prevent lost updates in a multi-leader or leaderless database?",
        "Is a single UPDATE ... SET n = n + 1 safe at READ COMMITTED?",
      ],
      pitfalls: [
        "Saying \"wrap it in a transaction\" fixes it at read committed",
        "Assuming MySQL's REPEATABLE READ detects lost updates",
        "Comparing whole old contents in a CAS instead of a version number",
        "Relying on last-write-wins replication for counters",
      ],
    },
    {
      id: "q-transfer-at-read-committed",
      q: "Your service runs on PostgreSQL at its default isolation level. A /transfer endpoint reads the sender's balance, checks it is at least the amount, then debits the sender and credits the receiver. What can go wrong under concurrency, and how would you fix it?",
      diff: "medium",
      section: "lost-updates",
      a: `<p><strong>The bug.</strong> PostgreSQL's default is READ COMMITTED. It stops dirty reads and dirty writes, but not check-then-act races. Take two concurrent $80 transfers from an account holding $100. Both read 100, both pass the check "80 &lt;= 100", and both debit. The balance ends at -60. Wrapping the steps in a transaction does not help at this level.</p>
<p>What kind of anomaly this is depends on how the balance is stored. If it's one column, this is the lost-update pattern: a read-modify-write of one row whose read went stale. So PostgreSQL's REPEATABLE READ would abort the second transfer. If the balance is computed as SUM over a ledger table, it's write skew via a phantom, because each transfer inserts a new ledger row. Only SERIALIZABLE or explicit locking catches that.</p>
<p><strong>Fixes, strongest first:</strong></p>
<ul>
<li><strong>Conditional atomic UPDATE</strong>: <code>UPDATE accounts SET balance = balance - 80 WHERE id = :from AND balance &gt;= 80</code>, then check the affected-row count. A count of 0 means insufficient funds, so roll back. This is safe at read committed. The second UPDATE waits for the first one's row lock, then re-evaluates its WHERE clause against the newest version. It sees 20 and updates nothing.</li>
<li><strong>Lock the sender row</strong>: <code>SELECT balance FROM accounts WHERE id = :from FOR UPDATE</code>, check in code, then UPDATE. Use this when the rule is too complex for one statement, such as daily limits or fraud checks.</li>
<li><strong>SERIALIZABLE</strong> with a retry loop on 40001, which also protects rules you didn't think of.</li>
<li><strong>Backstop</strong>: <code>CHECK (balance &gt;= 0)</code>, so a missed code path fails loudly instead of overdrawing.</li>
</ul>
<p><strong>The rest of a strong answer.</strong> Do the debit and the credit in <strong>one transaction</strong>, for atomicity. When you lock two accounts, lock them in a <strong>consistent order</strong>, lower id first, so that concurrent A-to-B and B-to-A transfers can't deadlock. Accept a <strong>client idempotency key</strong> and store it under a UNIQUE constraint in the same transaction, so a retry after a timeout cannot transfer twice.</p>
<p>For a ledger design, lock the account row before inserting entries. That gives transactions a real row to collide on, which is a materialized conflict. Or run SERIALIZABLE. Flexcoin's 2014 loss of about 896 BTC had this shape: thousands of simultaneous transfers passed the balance check before balances were updated.</p>`,
      followups: [
        "What if the balance is computed as SUM over a ledger table instead of stored in a row?",
        "How do you avoid deadlocks when A pays B while B pays A?",
        "What changes if the two accounts live on different shards?",
        "How would the client safely retry after a timeout?",
        "A flash sale has 100 units and 50,000 buyers arriving at once: how do you avoid overselling, and what becomes the bottleneck?",
      ],
      pitfalls: [
        "Saying \"wrap it in a transaction\" is enough at read committed",
        "Checking the balance in application code without a lock or a conditional write",
        "Ignoring the affected-row count of a conditional UPDATE",
        "Locking accounts in request order, so concurrent opposite transfers deadlock",
      ],
    },
    {
      id: "q-hot-counter",
      q: "Design a 'likes' counter for a viral post receiving tens of thousands of likes per second, without losing updates.",
      diff: "hard",
      section: "lost-updates",
      a: `<p><strong>Correctness first.</strong> A read-modify-write in the application loses updates: read <code>likes</code>, then write <code>likes + 1</code>. <code>UPDATE posts SET likes = likes + 1 WHERE id = ?</code> is correct. But every increment of that post waits for the same row lock, and the lock is held until each commit's log flush completes. So increments of one row run one commit at a time, and that single row becomes the bottleneck. The problem to design around is contention, not correctness.</p>
<p><strong>Options:</strong></p>
<ul>
<li><strong>Model the like, not the number.</strong> A like is set membership: store <code>(user_id, post_id)</code> under a UNIQUE constraint, so double clicks and retries are idempotent and an unlike is a DELETE. Compute the count asynchronously from those rows or their change stream.</li>
<li><strong>Sharded counters.</strong> Keep N sub-rows per post, increment a random one, and sum the N rows on read. Lock contention drops by a factor of N, and reads become slightly more expensive.</li>
<li><strong>Buffer in memory.</strong> Redis <code>INCR</code> is single-threaded and atomic, so it absorbs the burst. The deltas are flushed to the database periodically. Either accept a small loss window if the buffer node crashes, or make the flush idempotent by recording which deltas have been applied.</li>
<li><strong>Log and aggregate.</strong> Append like events to a log partitioned by post id, for example Kafka. Aggregate them in a stream processor with idempotent or exactly-once offset handling (<a href="#/ch11/concepts/exactly-once-semantics">Chapter 11</a>). Each post's partition has one consumer, so no locks are needed.</li>
<li><strong>Across regions</strong>, use a CRDT counter (<a href="#/ch5/concepts/crdts">Chapter 5</a>) rather than last-write-wins replication of the value, which drops increments.</li>
</ul>
<p>Ask whether exact real-time counts are required. Most products display approximate counts like "12.4K", and those may lag by seconds. The user's own like, though, must appear immediately. That's a read-your-writes concern, and it's served from the membership row or from client state, not from the aggregate.</p>`,
      followups: [
        "How do unlikes work with your design?",
        "How do you show a user their own like immediately (read-your-writes)?",
        "What is lost if the buffering node crashes?",
      ],
      pitfalls: [
        "SELECT then UPDATE in application code",
        "A distributed lock around every increment",
        "Last-write-wins replication of counter values across regions",
      ],
    },

    // --- write-skew-phantoms ---
    {
      id: "q03",
      q: "Explain write skew with a concrete example.",
      diff: "hard",
      section: "write-skew-phantoms",
      a: `<p><strong>Setup:</strong> a hospital rule says at least one doctor must be on call per shift. Alice and Bob are both on call for shift 1234. Both feel ill and click "go off call" at the same moment, under snapshot isolation.</p>
<ol>
<li>Alice's transaction runs <code>SELECT COUNT(*) FROM doctors WHERE on_call AND shift_id = 1234</code> and gets 2. It decides going off call is safe, then runs <code>UPDATE doctors SET on_call = false WHERE name = 'Alice' AND shift_id = 1234</code>.</li>
<li>Bob's transaction runs concurrently and reads its own snapshot. The count is 2 there too, so it updates Bob's row.</li>
<li>Both commit. Nobody is on call.</li>
</ol>
<p><strong>Why nothing caught it:</strong> they wrote different rows, so there was no dirty write and no lost update. Row-level lost-update detection and atomic operations don't apply. Each transaction was correct on its own. But each one's premise, the count, was invalidated by the other's write.</p>
<p><strong>Fixes:</strong></p>
<ul>
<li><strong>SERIALIZABLE</strong>: PostgreSQL's SSI aborts one of them. Under 2PL, one waits (or deadlocks and is retried) and then sees the change.</li>
<li><strong>Lock the premise rows</strong>: <code>SELECT * FROM doctors WHERE on_call AND shift_id = 1234 FOR UPDATE</code>, then count in the application. PostgreSQL rejects FOR UPDATE combined with an aggregate such as <code>COUNT(*)</code>. Bob's query waits for Alice's lock. At read committed, it then re-checks the rows and finds only himself on call. At PostgreSQL REPEATABLE READ, it fails with a serialization error and is retried.</li>
<li><strong>Materialize the aggregate</strong>: keep <code>on_call_count</code> on the shift row, and decrement it with <code>UPDATE shifts SET on_call_count = on_call_count - 1 WHERE id = 1234 AND on_call_count &gt; 1</code>. That turns write skew into a conflict on one row.</li>
</ul>
<p><strong>The phantom variant</strong> is harder. In room booking, the premise is "no overlapping booking exists", so FOR UPDATE has nothing to lock. PostgreSQL and Oracle lock nothing. InnoDB at REPEATABLE READ takes gap locks that block the conflicting insert, and they often deadlock.</p>
<p>The fixes there are a constraint, materialized slot rows locked with FOR UPDATE, or SERIALIZABLE. For the constraint, use UNIQUE on discrete slots, or PostgreSQL's <code>EXCLUDE USING gist</code> for overlapping ranges.</p>`,
      followups: [
        "What happens to Bob's FOR UPDATE query at READ COMMITTED in PostgreSQL once Alice commits?",
        "How would SSI detect this case?",
        "Could a CHECK constraint enforce \"at least one doctor on call\"? Why or why not?",
      ],
      pitfalls: [
        "Calling it a lost update or a dirty write",
        "Using FOR UPDATE with COUNT(*) (PostgreSQL rejects it)",
        "Assuming FOR UPDATE helps when the premise is that no rows exist",
        "Believing snapshot isolation prevents it",
      ],
    },
    {
      id: "q-write-skew-vs-lost-update",
      q: "How is write skew different from a lost update, and why doesn't SELECT ... FOR UPDATE always fix it?",
      diff: "medium",
      section: "write-skew-phantoms",
      a: `<ul>
<li><strong>Lost update</strong>: two transactions read-modify-write the <strong>same object</strong>, and the later write overwrites the earlier change. Two likes become one. Because both write one object, it can be caught per row. The tools are atomic operations, compare-and-set, explicit locks, or snapshot isolation's automatic detection. PostgreSQL, Oracle and SQL Server have that detection, but MySQL REPEATABLE READ doesn't.</li>
<li><strong>Write skew</strong>: two transactions read <strong>overlapping data</strong>, which is the premise for their decisions. Then they write <strong>different objects</strong>. Each is valid alone. Together they break an invariant that spans objects, such as leaving no doctor on call. There is no write-write conflict to detect, so snapshot isolation and row-level detection let it through. A lost update is the special case in which both write the same object.</li>
</ul>
<p><strong>Why FOR UPDATE isn't a universal fix.</strong> It locks the rows a query <em>returns</em>. That works when the premise rows exist. Lock every on-call doctor of the shift with <code>SELECT * ... WHERE on_call AND shift_id = 1234 FOR UPDATE</code>, and the second transaction waits. Then it either re-reads the changed rows (read committed) or is aborted and retried (PostgreSQL REPEATABLE READ).</p>
<p>It fails when the premise is that rows are <strong>absent</strong>: a free room, an unused username, or a spending total that new rows would push over a limit. The query returns nothing, so nothing is locked, and a concurrent INSERT is a phantom. PostgreSQL and Oracle lock nothing in that case. InnoDB at REPEATABLE READ takes gap locks that block the insert, often via a deadlock.</p>
<p><strong>Fixes for the phantom case:</strong> UNIQUE or EXCLUDE constraints, materialized conflict rows, or SERIALIZABLE. SERIALIZABLE uses predicate or index-range locks under 2PL, and SIREAD tracking under SSI.</p>`,
      followups: [
        "Is write skew possible under read committed? Under Oracle's SERIALIZABLE?",
        "How does 2PL prevent phantoms?",
        "Give a write skew example from a system you've built.",
      ],
      pitfalls: [
        "Calling write skew a dirty write",
        "Believing snapshot isolation prevents write skew",
        "Using FOR UPDATE with COUNT(*) in PostgreSQL, which rejects it, or on an empty result, where it locks nothing",
      ],
    },
    {
      id: "q02",
      q: "What's the difference between snapshot isolation and serializable?",
      diff: "hard",
      section: "write-skew-phantoms",
      a: `<p><strong>Snapshot isolation (SI)</strong>: each transaction reads a consistent snapshot of everything committed when it started. It uses MVCC, so readers and writers never block each other. It prevents dirty reads, dirty writes, read skew, and phantoms in read-only queries. Lost-update detection varies. PostgreSQL REPEATABLE READ, Oracle SERIALIZABLE and SQL Server SNAPSHOT abort the second writer. MySQL REPEATABLE READ doesn't. SI <strong>allows write skew</strong>, including write skew caused by phantoms.</p>
<p><strong>Serializable</strong>: the outcome equals some serial execution of the same transactions, so every anomaly is prevented, write skew included. There are three implementations. Actual serial execution is used by VoltDB and Redis. Two-phase locking with index-range locks is used by MySQL InnoDB and SQL Server at SERIALIZABLE, and by Spanner. SSI is used by PostgreSQL 9.1+. It is SI plus conflict tracking that aborts transactions acting on stale premises.</p>
<p><strong>The example:</strong> Alice and Bob are both on call. Each checks "are at least two doctors on call?" in their own snapshot, sees 2, and takes only themselves off call. They write different rows, so SI commits both and nobody is on call. Under SERIALIZABLE in PostgreSQL, one of them is aborted with SQLSTATE 40001. Its retry sees that only one doctor remains.</p>
<p><strong>Two details to get right.</strong> First, serializable means equivalent to <em>some</em> serial order, not to real-time order. "Every read sees the latest write" is linearizability (Chapter 9). The two combined are strict serializability, which Spanner calls external consistency. Second, labels don't settle it: Oracle's SERIALIZABLE is SI.</p>
<p>Without SERIALIZABLE, you can make the doctors case safe in two ways. Lock the premise rows with <code>SELECT * ... FOR UPDATE</code>, or keep a per-shift count updated with a conditional UPDATE.</p>`,
      followups: [
        "How would you make the doctors case safe without SERIALIZABLE?",
        "Why do databases default to something weaker than serializable?",
        "Is serializable the same as linearizable?",
        "How does PostgreSQL's SERIALIZABLE catch the doctors case?",
      ],
      pitfalls: [
        "Saying SI prevents everything except phantoms",
        "Claiming serializable means transactions take effect in the order they started",
        "Assuming Oracle's SERIALIZABLE is serializable",
      ],
    },
    {
      id: "q-no-double-booking",
      q: "Design the backend for a meeting-room (or seat) booking system that must never double-book, even under heavy concurrent demand.",
      diff: "hard",
      section: "write-skew-phantoms",
      a: `<p><strong>Name the problem.</strong> "Check that no booking overlaps, then insert" is check-then-insert, which makes it a <strong>phantom</strong> problem. Under snapshot isolation, two requests both see the slot free and both insert. That's write skew. <code>SELECT ... FOR UPDATE</code> on the bookings query locks nothing when the slot is free, at least in PostgreSQL and Oracle. So the design must give the database something that conflicts.</p>
<p><strong>Options, simplest first:</strong></p>
<ol>
<li><strong>Discrete slots plus UNIQUE</strong>: if bookings are whole units such as seats or 30-minute blocks, add <code>UNIQUE (room_id, slot_start)</code>. The database rejects the second insert at any isolation level, and the app maps the violation to "already taken".</li>
<li><strong>Arbitrary intervals plus an exclusion constraint</strong> (PostgreSQL): <code>EXCLUDE USING gist (room_id WITH =, during WITH &amp;&amp;)</code> on a range column. The btree_gist extension provides the equality part. A second overlapping insert waits for the first transaction, then fails if that one committed.</li>
<li><strong>A lock row per room</strong>: run <code>SELECT id FROM rooms WHERE id = :room FOR UPDATE</code> before checking and inserting. That serializes bookings per room, which is a materialized conflict. It works at read committed. Under PostgreSQL REPEATABLE READ the later check still reads the old snapshot, so UPDATE the room row instead, or use SERIALIZABLE.</li>
<li><strong>SERIALIZABLE plus retries</strong>: PostgreSQL's SSI aborts one of the two conflicting bookings. Good when rules are complex, such as capacity limits or multi-room events.</li>
<li><strong>A single writer per room</strong>, at very high scale. Route all requests for a room through one partition of a log keyed by room id, and process them sequentially. This is the streaming form of serial execution (<a href="#/ch12/concepts/enforcing-constraints-on-streams">Chapter 12</a>).</li>
</ol>
<p><strong>The rest of the system.</strong> Multi-step checkout uses <strong>tentative holds</strong>: rows with an <code>expires_at</code>, covered by the same constraint. A sweeper releases the expired ones. Every booking request carries an <strong>idempotency key</strong>, so a retried request can't create a second booking.</p>
<p>Availability <strong>browsing</strong> can be served from replicas or a cache. The <strong>final check</strong> must run on the primary, inside the booking transaction. To book several rooms atomically, insert them in one transaction in a consistent order, such as sorted room ids, to avoid deadlocks.</p>`,
      followups: [
        "How do you book several rooms atomically without deadlocks?",
        "Rooms are sharded across databases: what now?",
        "How do holds expire safely if the payment step is slow?",
        "Why not use a Redis lock around the booking?",
        "You used materialized slot rows under REPEATABLE READ in PostgreSQL. Is that still safe?",
      ],
      pitfalls: [
        "SELECT ... FOR UPDATE on the bookings table. In PostgreSQL or Oracle it locks nothing when the slot is free, and InnoDB's gap locks block it but tend to deadlock",
        "App-level uniqueness validation (the Rails validates_uniqueness_of race)",
        "Doing the final availability check against a replica or cache",
        "Using a distributed lock without fencing tokens (Chapter 8)",
      ],
    },

    // --- serial-execution ---
    {
      id: "q-single-threaded-db",
      q: "Redis and VoltDB execute transactions on a single thread. Why can that be fast, and when does the design break down?",
      diff: "medium",
      section: "serial-execution",
      a: `<p><strong>Why it's fast:</strong></p>
<ul>
<li><strong>No locks, latches or lock-wait queues.</strong> With one thread executing, nothing can interleave, so every transaction is serializable by construction.</li>
<li><strong>Data in memory</strong>, so the thread never waits for disk.</li>
<li><strong>Transactions submitted whole</strong>: Lua scripts or Functions in Redis, Java stored procedures in VoltDB. The thread never waits for the network or the application in the middle of a transaction.</li>
<li>Each operation takes microseconds, so one core sustains a very high rate. The 2008 "OLTP Through the Looking Glass" study found that a conventional engine spends most of its instructions on buffer management, latching, locking and logging rather than useful work.</li>
</ul>
<p><strong>Where it breaks down:</strong></p>
<ul>
<li><strong>One core per partition.</strong> Scaling means partitioning. Redis Cluster divides keys into 16,384 hash slots, and a multi-key command or script must touch a single slot. Hash tags such as <code>{user:42}</code> force related keys into the same slot. VoltDB runs one thread per partition, but cross-partition transactions need coordination and are far slower.</li>
<li><strong>One slow transaction stalls everyone.</strong> A long Lua script, <code>KEYS *</code> or a large <code>SORT</code> blocks all other clients. Once a script runs past the busy threshold, which is 5 seconds by default, Redis starts answering everyone else with BUSY errors until the script finishes or is killed.</li>
<li><strong>Data must fit in memory</strong>, and interactive transactions don't fit the model at all.</li>
<li><strong>Transactions are weaker than people assume.</strong> Redis MULTI/EXEC provides isolation, meaning no interleaving, but <strong>no rollback</strong>. If one queued command fails at runtime, the others still apply. WATCH adds optimistic check-and-set: EXEC fails if a watched key changed. A Lua script that errors midway does not undo its earlier writes.</li>
</ul>
<p>Redis 6's I/O threads parallelize socket reads and writes, but command execution remains single-threaded. The same idea appears in LMAX's single-threaded business logic and in Datomic's single transactor.</p>`,
      followups: [
        "How does VoltDB replicate if it ships procedures rather than row changes?",
        "What did Redis 6's I/O threads change, and what didn't they change?",
        "When would you choose a design like LMAX's single-threaded business logic?",
      ],
      pitfalls: [
        "Claiming Redis MULTI/EXEC rolls back on error",
        "Saying single-threaded means it can't use multiple cores at all (partitions can)",
        "Running long Lua scripts in production Redis",
      ],
    },

    // --- two-phase-locking ---
    {
      id: "q-2pl-vs-2pc",
      q: "What is the difference between two-phase locking and two-phase commit? Do real systems use both?",
      diff: "easy",
      section: "two-phase-locking",
      a: `<p>They solve different problems.</p>
<ul>
<li><strong>Two-phase locking (2PL)</strong> is <strong>concurrency control inside one database</strong>, used to get serializable isolation. Transactions take shared locks to read and exclusive locks to write. They never acquire a lock after releasing one, and in practice they hold every lock until commit or abort. The cost is waiting, deadlocks and unstable tail latency.</li>
<li><strong>Two-phase commit (2PC)</strong> is an <strong>atomic-commit protocol across several nodes</strong> or resource managers (<a href="#/ch9/learn/two-phase-commit">Chapter 9</a>). The coordinator asks every participant to prepare. Each one votes yes or no, and a yes is a promise that it can commit, even after a crash. The coordinator then tells all of them to commit, or all to abort. The cost is extra round trips, and blocking if the coordinator fails after participants have prepared.</li>
</ul>
<p>They are independent of each other, and real systems often combine them. Spanner uses 2PL (with wound-wait) for isolation in read-write transactions, and 2PC across the shards a transaction touches. The painful part is how the two interact. A prepared participant must keep holding its locks until it learns the decision, so a coordinator outage can block other transactions on those rows.</p>`,
      followups: [
        "What happens to a prepared participant's locks if the coordinator crashes?",
        "Does 2PC give you isolation?",
        "Why do many microservice designs avoid 2PC altogether?",
      ],
      pitfalls: [
        "Treating 2PL and 2PC as the same thing",
        "Saying 2PC makes transactions serializable",
        "Describing 2PL's two phases as \"prepare\" and \"commit\"",
      ],
    },
    {
      id: "q-deadlocks",
      q: "How do databases deal with deadlocks, and what can you do in application code to make them rarer?",
      diff: "medium",
      section: "two-phase-locking",
      a: `<p>A deadlock is a <strong>cycle in the wait-for graph</strong>: T1 waits for a lock T2 holds while T2 waits for one T1 holds. Nobody can proceed until the system breaks the cycle.</p>
<p><strong>What databases do:</strong></p>
<ul>
<li><strong>Detect and abort a victim.</strong> InnoDB checks for cycles on every lock wait by default. PostgreSQL checks only once a wait exceeds <code>deadlock_timeout</code>, which is 1 s by default. The victim gets an error (PostgreSQL 40P01, MySQL 1213, Oracle ORA-00060), and the application must handle it by retrying the whole transaction.</li>
<li><strong>Time out.</strong> Lock-wait timeouts catch what detection misses, though bluntly. InnoDB's is <code>innodb_lock_wait_timeout</code>, 50 s by default.</li>
<li><strong>Prevent by age.</strong> Wound-wait (used by Spanner) and wait-die order transactions by start time, so a cycle can never form. The cost is some unnecessary aborts.</li>
</ul>
<p><strong>Why 2PL deadlocks so much more than read committed:</strong> under 2PL, reads take shared locks. Say two transactions each read the same row and then try to update it. Each waits for the other's shared lock, and that's a cycle. Under MVCC read committed, plain reads take no locks, so only write-write orderings can deadlock.</p>
<p><strong>Application mitigations.</strong> Acquire locks in a <strong>consistent global order</strong>, such as lower account id first. Take the write lock up front with <code>SELECT ... FOR UPDATE</code> instead of reading first and upgrading later. Keep transactions short, and never wait for a user inside one. Index the columns you search, so fewer rows and ranges are locked. Retry the whole transaction with backoff and jitter.</p>`,
      followups: [
        "Why does \"read, then update\" deadlock under SERIALIZABLE in MySQL but not under READ COMMITTED?",
        "What is wound-wait, and why might a distributed database prefer it to deadlock detection?",
        "Two transfers run A to B and B to A at the same moment: walk through the deadlock and the fix.",
      ],
      pitfalls: [
        "Treating a deadlock error as a database bug rather than a normal, retryable outcome",
        "Retrying only the failed statement",
        "Raising lock timeouts instead of fixing lock order",
      ],
    },
    {
      id: "q-2pl-phantoms",
      q: "Row locks can't lock a row that doesn't exist yet. How does two-phase locking stay serializable when a transaction's decision depends on rows being absent?",
      diff: "hard",
      section: "two-phase-locking",
      a: `<p><strong>The problem is the phantom.</strong> A booking transaction asks "any booking for room 123 overlapping 12:00 to 13:00?", finds none, and inserts one. Under 2PL with row locks only, the empty result locked nothing. A second transaction runs the same check, also finds nothing, and inserts too. That's a double booking, which is write skew through a phantom. Serializability needs a lock on the <em>question</em>, not just on the rows that answered it.</p>
<ul>
<li><strong>Predicate locks</strong> (the System R group, 1976): the reader takes a shared lock on the search condition itself, for example <code>room_id = 123 AND end_time &gt; '12:00' AND start_time &lt; '13:00'</code>. Before any insert, update or delete, the database checks whether the old or new version of the row matches a predicate held by another transaction. If it does, the writer waits. This covers rows that don't exist yet and gives true serializability. But matching every write against every active predicate is too slow, so mainstream databases don't implement it in this pure form.</li>
<li><strong>Index-range locks</strong> (next-key locking) approximate the predicate with a <em>larger</em> range that is cheap to check. The lock is attached to an index the query used. It could cover the index entries for room 123 at all times, or a time range across all rooms. Any write that could match the predicate must touch that part of the index, so it hits the lock. Over-locking causes false conflicts, but it costs far less. With no suitable index, the database falls back to locking much more, up to the whole table.</li>
</ul>
<p><strong>In real systems.</strong> MySQL InnoDB uses next-key locks, which are a record lock plus a lock on the gap before it. It takes them for locking reads, UPDATE and DELETE at REPEATABLE READ and SERIALIZABLE. An INSERT into a locked gap waits. At READ COMMITTED, InnoDB turns gap locking off for searches, so the phantom gets through.</p>
<p>Gap locks held by different transactions don't conflict with each other. So two bookers can both lock the empty gap and then deadlock on their inserts. One is aborted, and its retry sees the other's booking.</p>
<p>SQL Server uses key-range locks at SERIALIZABLE. PostgreSQL has no blocking predicate locks. <code>SELECT ... FOR UPDATE</code> on an empty result locks nothing at any level. Its SERIALIZABLE (SSI) records non-blocking SIREAD "predicate locks" and aborts at commit instead.</p>
<p><strong>A strong close:</strong> if the rule fits a constraint, prefer the constraint. Use UNIQUE for discrete slots, or a PostgreSQL <code>EXCLUDE</code> constraint for overlapping ranges. A constraint works at every isolation level. Otherwise, materialize the conflict as lockable rows. Or run SERIALIZABLE, and index the columns you search so the locks stay narrow.</p>`,
      followups: [
        "Why doesn't SELECT ... FOR UPDATE stop the double booking in PostgreSQL, when it does in MySQL at REPEATABLE READ?",
        "What happens to the locks if the booking query can't use an index?",
        "Why do gap locks in InnoDB make deadlocks more likely, and what should the application do about it?",
        "How does SSI handle the same booking race without blocking?",
      ],
      pitfalls: [
        "Claiming row-level locks prevent phantoms",
        "Saying databases implement exact predicate locks (they approximate them with index ranges)",
        "Forgetting that a missing index widens the lock, up to the whole table",
        "Assuming PostgreSQL's SIREAD \"predicate locks\" block writers",
      ],
    },

    // --- ssi ---
    {
      id: "q05",
      q: "How does Serializable Snapshot Isolation (SSI) work?",
      diff: "hard",
      section: "ssi",
      a: `<p>SSI is <strong>optimistic serializable isolation built on snapshot isolation</strong>. Cahill, Röhm and Fekete published it in 2008, and PostgreSQL has used it for SERIALIZABLE since 9.1. Transactions read from MVCC snapshots and never wait for each other's reads. The database tracks enough to notice when a transaction acted on a <strong>premise</strong> that is no longer true, and it aborts that transaction.</p>
<p><strong>Two cases it detects.</strong> In the doctors example, T42 is Alice and T43 is Bob:</p>
<ol>
<li><strong>Stale MVCC read</strong>, where the write came before the read. T43 reads Alice's row while T42's update of it is still uncommitted, so the visibility rules make T43 ignore that write. The database records that T43 ignored a write by T42. When T43 commits, it checks whether any ignored write has since committed. If one has, T43 is aborted.</li>
<li><strong>Write after read.</strong> Both transactions read the on-call doctors for shift 1234, and the database leaves a <strong>SIREAD mark</strong> on what each one read. When T42 then writes Alice's row, it finds T43's mark and flags that T43's read may be outdated. The mark is a tripwire, not a blocking lock. T43's write flags T42 in turn. T42 commits first and succeeds. When T43 tries to commit, a conflicting write it was warned about has committed, so T43 is aborted.</li>
</ol>
<p><strong>Why wait until commit?</strong> At read time the stale read might be harmless. T43 might be read-only, T42 might abort, or T42 might still be uncommitted when T43 commits. Waiting avoids needless aborts and keeps snapshot isolation's cheap long reads.</p>
<p><strong>In PostgreSQL</strong>, SSI aborts on "dangerous structures". That means two consecutive read-write antidependencies among concurrent transactions: T1 to T2 to T3, with T3 committing first. A read-write antidependency is when one transaction reads something that a concurrent transaction writes. PostgreSQL aborts on this pattern rather than on proven cycles, so some aborts are false positives.</p>
<p>The error is SQLSTATE 40001 ("could not serialize access due to read/write dependencies among transactions"). It can surface at an earlier statement, not only at COMMIT. The application retries the whole transaction.</p>
<p>SIREAD locks can be promoted from row to page to relation under memory pressure. A sequential scan takes a relation-level one, so missing indexes raise the abort rate. In a rare three-transaction case, even a read-only transaction can be aborted. This is the read-only anomaly of Fekete, O'Neil and O'Neil (2004). <code>READ ONLY DEFERRABLE</code> avoids it by waiting for a safe snapshot.</p>
<p><strong>Trade-offs:</strong> there are no lock waits, latency is predictable, and it scales across cores. FoundationDB applies a similar optimistic approach across machines. But abort rates climb with contention, and long read-write transactions are likely to be aborted, so keep them short.</p>`,
      followups: [
        "Why does SSI wait until commit instead of aborting at the stale read?",
        "Which workloads make SSI abort a lot?",
        "Can a read-only transaction be aborted under PostgreSQL SERIALIZABLE?",
        "How does SSI differ from 2PL with index-range locks?",
      ],
      pitfalls: [
        "Saying SSI takes read locks that block writers",
        "Claiming it aborts only on real cycles, with no false positives",
        "Retrying only the failed statement",
        "Assuming read-only transactions can never be aborted",
      ],
    },
    {
      id: "q08",
      q: "What's the difference between optimistic and pessimistic concurrency control?",
      diff: "medium",
      section: "ssi",
      a: `<p><strong>Pessimistic</strong> control assumes conflicts are likely, and it makes transactions wait until it is safe to proceed. Examples are 2PL and explicit <code>SELECT ... FOR UPDATE</code>. Serial execution is the extreme case, as if every transaction locked everything.</p>
<p><strong>Optimistic</strong> control proceeds without waiting. It validates at the end, and it aborts and retries if a conflict actually happened. Examples are SSI, classic OCC (Kung and Robinson, 1981) and compare-and-set.</p>
<ul>
<li><strong>Optimistic wins</strong> when conflicts are rare and the system has spare capacity: no lock waits, no read-lock deadlocks, predictable latency.</li>
<li><strong>Pessimistic wins</strong> under high contention: each abort throws away completed work and the retry adds load. Near maximum throughput that feedback loop makes overload worse.</li>
<li><strong>Hot-row example</strong>: a flash-sale inventory row with thousands of concurrent buyers. Under SSI most transactions abort and retry. Under 2PL they queue. The best answer for both is to shrink the critical section to one conditional atomic UPDATE.</li>
<li><strong>Commutative operations</strong> such as increments need not count as conflicts, so expressing changes as atomic operations reduces contention under either approach.</li>
</ul>
<p>Outside databases the same split appears. Compare-and-set on a Kubernetes resourceVersion, DynamoDB conditional writes and a rejected non-fast-forward <code>git push</code> are optimistic. A mutex is pessimistic.</p>`,
      followups: [
        "Why can optimistic concurrency make an overloaded system worse?",
        "Is CAS on a version column optimistic or pessimistic? What about SELECT ... FOR UPDATE?",
        "How would you handle a hot row under each approach?",
      ],
      pitfalls: [
        "Saying optimistic is always faster",
        "Ignoring the cost of retries near capacity",
        "Treating serial execution as optimistic",
      ],
    },
    {
      id: "q07",
      q: "When would you pick each of the three serializable implementations?",
      diff: "hard",
      section: "ssi",
      a: `<p>Decide by data size, transaction shape and, above all, <strong>contention</strong>.</p>
<ul>
<li><strong>Actual serial execution</strong> (VoltDB, Redis, Datomic's transactor) fits when three things hold. Transactions are tiny and can be submitted whole as stored procedures. The active data fits in memory. And the workload partitions so that almost every transaction touches one partition. There is no locking overhead, and it is serializable by construction. The costs are one core per partition, a single slow transaction that stalls everyone, and slow cross-partition work.</li>
<li><strong>Two-phase locking</strong> (MySQL InnoDB and SQL Server at SERIALIZABLE, Spanner's read-write transactions) is very much in use today. It's the better fit under <strong>high contention</strong>, where waiting in a queue wastes less than abort-retry storms. The costs: readers and writers block each other, and tail latency becomes unstable. Deadlocks need retries. Index-range locks need good indexes, or whole tables get locked.</li>
<li><strong>SSI</strong> (PostgreSQL SERIALIZABLE), along with related SSI-like optimistic schemes such as FoundationDB's and CockroachDB's, suits read-heavy or low-contention OLTP with spare capacity. Readers never block, latency is predictable, and read-only queries are cheap. The cost is aborts. They climb with contention and with long read-write transactions, so the application needs a retry loop.</li>
</ul>
<p>In practice you usually choose a database, not an algorithm. So ask what its SERIALIZABLE actually does. Oracle's is not serializable at all.</p>
<p>A rule of thumb: low contention and short transactions favor optimistic. Hot rows favor pessimistic or, better, redesigning the hot spot with atomic increments or sharded counters. Tiny, in-memory, cleanly partitioned workloads favor serial execution.</p>`,
      followups: [
        "Your workload has one extremely hot row. Which approach suffers least, and what would you change instead?",
        "Why does FoundationDB limit transactions to about 5 seconds?",
        "How do 2PL-based and SSI-based databases fail differently under overload?",
      ],
      pitfalls: [
        "Listing CockroachDB or FoundationDB as literal SSI implementations",
        "Calling 2PL obsolete (MySQL, SQL Server and Spanner use it today)",
        "Ignoring contention when choosing",
      ],
    },
    {
      id: "q-adopting-serializable",
      q: "Your team decides to run the application at SERIALIZABLE. What has to change in the application code and in operations?",
      diff: "medium",
      section: "ssi",
      a: `<p><strong>Expect transactions to fail, by design.</strong> They will now be aborted with serialization errors or deadlocks. PostgreSQL and CockroachDB report serialization errors as SQLSTATE 40001. Deadlocks come from 2PL engines such as MySQL and SQL Server. That is the mechanism working, not a bug.</p>
<p><strong>Application code:</strong></p>
<ul>
<li>Wrap every transaction in a <strong>retry loop</strong> that re-runs the whole transaction, including its reads and decisions. Use backoff, jitter and a retry cap. ORMs such as Rails and Django don't do this for you.</li>
<li><strong>No non-idempotent side effects inside the retried block</strong>: send emails and call external APIs after commit, through an outbox.</li>
<li><strong>Keep read-write transactions short.</strong> Move long reports to <code>READ ONLY</code> transactions (<code>DEFERRABLE</code> in PostgreSQL) or to a replica.</li>
<li><strong>Run every relevant transaction at SERIALIZABLE</strong>: PostgreSQL's SSI only protects serializable transactions from each other, so one code path left at read committed reopens the hole.</li>
</ul>
<p><strong>Operations.</strong> Monitor abort and retry rates per endpoint. Find hot rows and reduce contention with atomic operations or split counters. Make sure the columns you query are indexed, because in PostgreSQL a sequential scan takes a relation-level SIREAD lock and raises the abort rate. Test the retry path deliberately, for example with two sessions forcing the doctors write skew.</p>
<p><strong>What it doesn't buy:</strong> serializable is not linearizable. It doesn't promise that a transaction sees the latest write in real time, and it says nothing about stale reads from asynchronous replicas (Chapter 9).</p>`,
      followups: [
        "Which workloads make SSI abort a lot?",
        "How do 2PL-based SERIALIZABLE levels fail differently?",
        "How would you test that your retry logic is correct?",
      ],
      pitfalls: [
        "Retrying only the statement that failed instead of the whole transaction",
        "Leaving HTTP calls or emails inside the retried block",
        "Assuming serializable means \"sees the latest data\" (that's linearizability)",
      ],
    },
  ],
});
