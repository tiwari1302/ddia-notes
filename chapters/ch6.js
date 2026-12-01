// Chapter 6: Partitioning
// Authoring guide: docs/AUTHORING.md
DDIA.registerChapter({
  id: "ch6",
  part: 2,
  number: 6,
  title: "Partitioning",
  tagline: "Spread data and load evenly across machines. Keep key queries on one partition and grow without moving everything.",
  overview: `<p><strong>Partitioning</strong>, also called sharding, splits a dataset across machines and gives each record exactly one home partition. This lets you store more data and handle more writes than one machine could. Replication (Chapter 5) helps with reads and availability, but each replica still stores all the data and applies every write. Real systems need both, so they <a href="#/ch6/learn/why-partition">replicate each partition</a>. A <em>network</em> partition is a different thing: it's a failure covered in Chapter 8.</p>
<p>How should you place keys? Spread data <em>and</em> load evenly, keep your most important queries on one partition, and leave room to grow without moving everything. Those goals pull against each other. Sorted ranges make scans cheap, but sequential writes pile up in one range. Hashing spreads writes but scatters every range query on the key. No placement rule can split a single hot key. Queries by another attribute, ranges across entities, and multi-key transactions can fall outside one partition. The trade-off is reads that fan out (scatter-gather), slower writes, or coordination across partitions.</p>
<p>Start with <a href="#/ch6/learn/key-range">key ranges</a> and <a href="#/ch6/learn/hash-partitioning">hashing</a>, then see how compound keys and co-location use both ideas. No placement rule eliminates <a href="#/ch6/learn/hot-spots">hot spots</a>. Global <a href="#/ch6/learn/secondary-indexes">secondary indexes</a> split by the indexed value, or term, and cost more to write. Local indexes make reads fan out. When the cluster changes, <a href="#/ch6/learn/rebalancing">rebalancing</a> shows why hash mod N fails and what consistent hashing fixes. <a href="#/ch6/learn/rebalancing-strategies">Three strategies</a> decide how many partitions to use and what to move. The <a href="#/ch6/learn/rebalancing-operations">operations</a> question is who starts the move. <a href="#/ch6/learn/request-routing">Request routing</a> points clients to the current owner, which takes agreement. Chapter 9 shows how consensus solves that problem.</p>`,

  // ------------------------------------------------------------------
  // CONCEPTS (teaching order, grouped by deep-dive section)
  // ------------------------------------------------------------------
  concepts: [
    // --- why-partition ---
    {
      id: "partition",
      term: "Partition (shard)",
      def: `A partition is a slice of a dataset that can run like a small database on its own machine. A rule always maps the same key to the same partition, so every row, document, or key-value pair has <strong>exactly one home partition</strong>.`,
      problem: `One machine has finite disk, write throughput, and CPU. Read replicas don't lift those limits. Take an 8 TB database handling 25,000 writes/s: each replica stores all 8 TB and replays every write.`,
      why: `With evenly spread data and load, 10 nodes could hold 10 times the data and serve 10 times the single-partition queries. That scales <strong>data volume and write throughput</strong>. Uneven load, or skew, wastes nodes. One hot spot can leave 10 nodes doing the work of one. A key has to tell you where to look: random placement balances perfectly, but a lookup would have to ask every node. Some operations still span partitions, which adds cost and complexity to secondary-index queries, joins, and multi-key transactions. A <strong>network partition</strong> is a communication failure between nodes (Chapter 8).`,
      ex: `MongoDB, Elasticsearch, and SolrCloud call it a <em>shard</em>. HBase calls it a <em>region</em>, Bigtable a <em>tablet</em>, and Spanner a <em>split</em>. Couchbase uses <em>vBucket</em>, while Cassandra and Riak use <em>vnode</em> or token range. Kafka partitions are partitioned logs. Elasticsearch shards are document-partitioned: each one is a complete Lucene index over its own documents. In Cassandra, a <em>partition</em> is smaller: it's the set of rows that share one partition key. Cassandra places data by token range. Notion split its monolithic Postgres into 480 logical shards keyed by workspace ID.`,
      section: "why-partition",
    },
    {
      id: "partitioning-and-replication",
      term: "Partitioning + replication",
      def: `Replication copies each partition to several nodes, and each node holds copies of many partitions. A node usually <strong>leads some partitions and follows others</strong> in a leader-based system, while all copies of a partition are peers in a leaderless system.`,
      problem: `If each slice lives on just one node, losing that node makes its data unavailable. If you only replicate, you're still limited to one machine's storage and write capacity. Combining the two lets you scale and survive failures.`,
      why: `Partitioning and replication are mostly independent: you can use single-leader, multi-leader, or leaderless replication per partition. If one node led every partition, it would take every write and all partitions would need a new leader if it failed. Spread the leaders to spread the writes and limit the impact of a failure.`,
      ex: `Take 3 nodes and 3 partitions, each replicated 3 times. In this layout, each node leads one partition and follows two. MongoDB runs each shard as a replica set. Kafka spreads partition leaders across brokers and periodically puts them back on their preferred replicas to keep the load balanced. CockroachDB runs one Raft group per range. In Cassandra, the replication factor sets how many nodes store each token range. None is the leader.`,
      section: "why-partition",
    },

    // --- key-range ---
    {
      id: "key-range-partitioning",
      term: "Key-range partitioning",
      def: `Each partition owns one <strong>contiguous range of keys</strong>, with no gaps in the range, and keeps its records sorted by key. A router only needs the sorted list of boundaries to find where any key or range belongs.`,
      problem: `The key has to tell you where the record lives. For queries like "this sensor, last hour" or "orders in March", it helps to store neighboring keys together. But equal-width slices like A to F and G to L won't balance real data. Far more surnames start with S than with X.`,
      why: `Range scans visit only the partitions they overlap. Within each partition they read sorted data in sequence, using SSTables or B-trees (Chapter 3). The key works like a concatenated index: year, month, day, hour, and so on. Boundaries follow the data rather than staying evenly spaced. An administrator can set them, or the database can set them through <a href="#/ch6/concepts/dynamic-partitioning">dynamic partitioning</a>.<br><br>The catch is a <strong>moving hot spot</strong>. A timestamp or auto-increment ID at the front of the key sends new writes to the last range while older ranges go cold. MongoDB ObjectId, Snowflake ID, UUIDv7, and ULID can do the same. Put a well-spread value first, such as sensor ID before timestamp. Now "all sensors, this hour" takes one scan per sensor. Ranges only cause trouble when traffic piles up in one of them.`,
      ex: `Bigtable, HBase, RethinkDB, Spanner, CockroachDB, and TiKV use key ranges. MongoDB uses them for ranged sharding, its only option before 2.4. Bigtable's Webtable keys pages by reversed hostname, such as com.cnn.www, so each site's pages sit together. HBase and MongoDB warn that keys that only increase send every insert to one region or chunk. Spanner's schema docs recommend UUIDv4 or bit-reversed sequences instead of a sequential first key column.`,
      section: "key-range",
    },

    // --- hash-partitioning ---
    {
      id: "hash-based-partitioning",
      term: "Hash-based partitioning",
      def: `A hash function turns the key into a number; the partition whose <strong>range of hash values</strong> contains that number gets the record. The boundaries can be evenly spaced or pseudo-random, and you don't take the hash modulo the number of nodes.`,
      problem: `Key ranges need hand-tuned boundaries, and sequential keys overload the last range. You want writes to spread evenly without tuning, even when keys are sequential IDs or timestamps.`,
      why: `A good hash sends similar keys far apart, so sequential or clustered keys no longer overload one range. The price is <strong>order</strong>. Adjacent keys scatter, so a range query has to ask every partition. MongoDB broadcasts that query for hashed shards. Riak, Couchbase, and Voldemort don't support primary-key range queries at all. And no hash can fix one hot key: the same key always hashes to the same value.<br><br>The hash must be <strong>stable across processes, machines, languages and versions</strong>. It doesn't need to be cryptographically strong. Don't use a language's built-in hash: two app servers can put the same key in different places. Java's <code>Object.hashCode()</code> is based on object identity unless a class overrides it. Ruby's <code>Object#hash</code> can also differ, as can Python's <code>hash()</code> on strings, randomized per process since 3.3.`,
      ex: `Cassandra defaults to Murmur3Partitioner since 1.2. Its older RandomPartitioner used MD5, which MongoDB uses for hashed sharding. Voldemort uses Fowler-Noll-Vo. Redis Cluster uses CRC16 mod 16,384 to assign hash slots. DynamoDB hashes the partition key, and Couchbase uses CRC32 to assign 1,024 vBuckets.`,
      section: "hash-partitioning",
    },
    {
      id: "compound-partition-key",
      term: "Compound partition key",
      def: `A compound primary key has two parts: hash the first part, the <strong>partition key</strong>, to choose where the row goes. The rest sets the order inside the partition: Cassandra's <strong>clustering columns</strong> or DynamoDB's <strong>sort key</strong>.`,
      problem: `Hashing the whole key scatters each entity's records, so you can't scan them as a single range. Ranges alone can create hot spots. You want to spread the entities out and still read each one's records in order.`,
      why: `Spread data <em>across</em> entities and keep it sorted <em>within</em> each one. Use the entity your most important query targets as the partition key and the order you read in as the clustering key. A range scan is efficient if the query gives one partition-key value. The sort order only holds within that value. A query for "every user's posts in March" still has to ask multiple partitions and merge the results. One entity's partition can grow without bound, so heavy entities usually get a time bucket in the partition key.`,
      ex: `In Cassandra, use <code>PRIMARY KEY ((user_id), posted_at)</code>. DynamoDB's Query requires an exact partition-key value and allows a range on the sort key. Discord used <code>(channel_id, bucket)</code> as the partition key, with fixed 10-day buckets. It sorted messages by the time-ordered Snowflake <code>message_id</code>.`,
      section: "hash-partitioning",
    },
    {
      id: "data-colocation",
      term: "Co-location (co-partitioning)",
      def: `Choose partition keys so the records you read, join, or update together <strong>live in the same partition</strong>. For example, start every table's key with <code>tenant_id</code>.`,
      problem: `A join or transaction across two partitions needs a read that fans out or a distributed transaction. Either is slower and less available than staying on one partition.`,
      why: `Co-location is the main way to choose which operations stay cheap by keeping them on one partition. Cross-tenant features, global search, and uniqueness on a non-key column still need a global index, derived view, or cross-partition transaction.`,
      ex: `Spanner can interleave child tables. Figma groups tables with the same shard key into "colos", so joins and transactions within a colo stay on one shard. Citus co-locates distributed tables with the same distribution column so joins on it run locally. In Redis Cluster, the hash tag puts <code>{user42}.cart</code> and <code>{user42}.profile</code> in the same slot. Redis hashes only the text between the first <code>{</code> and the next <code>}</code> if that text isn't empty.`,
      section: "hash-partitioning",
    },

    // --- hot-spots ---
    {
      id: "hot-spot",
      term: "Hot spot (skew)",
      def: `A hot spot is a partition that handles much more traffic than other partitions. Skew means an uneven spread, either in traffic or in size, as when one partition keeps growing larger than the rest.`,
      problem: `Even perfect hashing sends every request for one key to the same partition. Cluster averages can look fine while that partition limits requests or slows everything else that uses it.`,
      why: `A hot range might get every new write because its keys start with "now". For one hot key, better hashing and extra nodes won't help: the key still maps to one partition. For <strong>read</strong> hot spots, use caches, content delivery networks (CDNs), or read replicas. You can also merge identical reads in flight. For <strong>write</strong> hot spots, split the key by <a href="#/ch6/concepts/key-salting">salting</a>, combine writes before they reach the database, or handle the hot entity separately. Use per-key metrics to find hot keys, since node averages hide them. Salt only the keys that need it, and track which ones you've split.`,
      ex: `Think of a viral post's like counter, a celebrity account, or one giant tenant. DynamoDB caps each partition at 1,000 write capacity units (WCU) and 3,000 read capacity units (RCU). One hot key gets throttled at that limit no matter how much capacity the table has left. Discord found that busy channels made Cassandra partitions hot and increased latency across the cluster. It added data services that combine concurrent reads of the same row. For DynamoDB, find hot keys with CloudWatch Contributor Insights. Bigtable and Spanner have Key Visualizer. In Redis, <code>redis-cli --hotkeys</code> requires an LFU eviction policy, which evicts the least frequently used keys.`,
      section: "hot-spots",
    },
    {
      id: "key-salting",
      term: "Key salting (write sharding)",
      def: `Turn one hot key into <strong>k sub-keys</strong> by adding a random or calculated suffix, from <code>post:42#0</code> to <code>post:42#k-1</code>. Writes spread across up to k partitions, but a full read must fetch and combine all k sub-keys.`,
      problem: `A single hot key always maps to one partition, so neither better hashing nor more nodes can relieve it.`,
      why: `Salting spreads a write hot spot that the partitioner can't split on its own. You also have to track which keys you've split. A <strong>random suffix</strong> spreads writes most evenly, but every read makes k requests, waits for the slowest, and merges the results. A <strong>calculated suffix</strong> such as hash(order_id) mod k still spreads writes and lets you find one specific item directly. Do this only for keys that are actually hot.`,
      ex: `DynamoDB calls this write sharding and documents both random and calculated suffixes on the partition key. Pick k based on the hot key's write rate. At 3,000 writes/s for items up to 1 KB, you need at least 3 suffixes. That's based on the 1,000 WCU limit per partition; use more for headroom. Sharded like and view counters work the same way. Increment a random shard and sum all the shards when you read.`,
      section: "hot-spots",
    },

    // --- secondary-indexes ---
    {
      id: "partitioning-secondary-indexes-local-by-document",
      term: "Partitioning secondary indexes (local/by document)",
      def: `A local secondary index lets you find documents by a field other than the partition key. Each partition indexes only its own documents, so this is also called a <strong>document-partitioned</strong> index.`,
      problem: `To query a non-key attribute, as in "all red cars", you need an index. One big index would bring back the single-machine bottleneck. Keeping the index with its documents means adding, updating, or deleting a document touches only one partition.`,
      why: `Writes stay cheap, and the index stays consistent with its documents. Unless a query names the partition key, an index lookup has to ask every partition and merge the results (<a href="#/ch6/concepts/scatter-gather">scatter-gather</a>). More partitions mean more work. Even in parallel, the requests still have to wait for the slowest partition (tail latency amplification, Chapter 1). A local index can't enforce uniqueness on a column outside the partition key. Vendors suggest including the partition key in your busiest index queries. That's not always possible, especially when a query uses several indexes.`,
      ex: `MongoDB, Riak, Elasticsearch, SolrCloud, and VoltDB use local indexes. So does Cassandra, including Storage-Attached Indexing in 5.0. Elasticsearch searches one copy of each shard, then a coordinating node merges the top hits. DynamoDB manages local secondary indexes for you. They use the same partition key and a different sort key, and allow strongly consistent reads.`,
      section: "secondary-indexes",
    },
    {
      id: "partitioning-secondary-indexes-global-by-term",
      term: "Partitioning secondary indexes (global/by term)",
      def: `A global secondary index covers the whole dataset and puts all entries for <strong>one field value</strong> in the same index partition. So <code>color:red</code> has one home in the index, wherever the car documents live.`,
      problem: `A query by indexed value alone has to search every local index. If you split the index by value instead, the query knows where to look.`,
      why: `Split by the field value itself, called the term, to keep range scans like prices between 1,000 and 2,000. Or hash the term to spread load more evenly. A lookup hits one index partition, then fetches the documents unless the index already stores the fields it needs, as with DynamoDB projections.<br><br>Writes do more work. One document write can touch several remote index partitions. Repainting a car from red to silver updates the data partition and both the "red" and "silver" index partitions. Updating them all as one operation takes a distributed transaction. Many systems update global indexes <strong>asynchronously</strong> instead, so a read right after a write may miss it. A global index updated in the same transaction can enforce uniqueness on a non-key column.`,
      ex: `DynamoDB's global secondary indexes (GSIs) update asynchronously and only allow eventually consistent reads. If a GSI has too little capacity, it throttles writes to the base table. The book cites Riak Search and Oracle. Oracle lets you choose local or global partitioned indexes. Spanner, CockroachDB, YugabyteDB, and TiDB give each index its own key range. They update it in the same transaction as the row, so reads are fresh but writes are slower.`,
      section: "secondary-indexes",
    },
    {
      id: "scatter-gather",
      term: "Scatter-gather query",
      def: `A scatter-gather query goes to many or all partitions at once, and a coordinator merges their partial results. The more partitions you ask, the more it costs, and the <strong>slowest</strong> partition sets the response time.`,
      problem: `When the data a query needs could be on any partition (a local secondary-index lookup, a range query over hashed keys), there is no way to target a single partition.`,
      why: `It's fine for rare or small queries, but expensive as your main way to read. Each query makes every partition do work and waits for the slowest (tail latency amplification, Chapter 1). If each partition is slow 1% of the time, a 100-way query is slow about 63% of the time (1 - 0.99<sup>100</sup>). You only need to fan out when the query lacks the partition key. A local-index query with the partition key goes to one partition.`,
      ex: `Elasticsearch searches every shard using query-then-fetch. MongoDB's mongos broadcasts queries without the shard key, and Figma's DBProxy runs scatter-gather for those queries too. Range queries on hash-partitioned keys also fan out.`,
      section: "secondary-indexes",
    },

    // --- rebalancing ---
    {
      id: "rebalancing",
      term: "Rebalancing",
      def: `Rebalancing moves partitions between nodes to share the data and load when a cluster changes. A good rebalance spreads the load fairly and moves only what's needed, while the old owner serves reads and writes until the switch.`,
      problem: `More data needs more disks, and more queries need more CPUs. When a machine fails, its partitions need new homes. You have to move partitions without downtime or a full reshuffle.`,
      why: `Keep the mapping from keys to partitions fixed as the node count changes. Then move whole partitions between nodes. Moving data competes with live traffic for network, disk, and CPU. If you're moving a cache, a flood of misses can overwhelm the store behind it. A poorly timed move, especially an automatic one, can make a failure worse (<a href="#/ch6/concepts/automatic-rebalancing">automatic vs manual</a>).`,
      ex: `Add an 11th node to a cluster of 10 with 1,000 fixed partitions. About 91 partitions (1/11) move, all to the new node. Notion went from 32 to 96 Postgres instances by moving whole logical shards. It kept the same 480 logical shards. Elasticsearch waits 1 minute by default after a node leaves before reallocating its shards, so a quick restart doesn't trigger a full reshuffle.`,
      section: "rebalancing",
    },
    {
      id: "hash-mod-n",
      term: "Hash mod N (anti-pattern)",
      def: `To pick a numbered node, take the remainder after dividing the key's hash by the node count N: node = hash(key) mod N. Adding one node remaps about <strong>N/(N+1)</strong> of all keys, mostly between nodes that were already there.`,
      problem: `This looks like a simple way to pick a node until the cluster changes size. Then nearly all the data or cache entries have to move at once.`,
      why: `A key stays put only if hash mod N equals hash mod (N+1). That holds for about 1 key in N+1. Going from 10 to 11 nodes moves about 91% of keys. The new node's fair share is about 9%, and that's all you need to move. To <strong>decouple placement from node count</strong>, move partitions instead of individual keys. Modulo itself is fine if the partition count is <em>fixed</em>, as in Redis Cluster's CRC16 mod 16,384.`,
      ex: `In the book, a key hashes to 123456. It lands on node 6 when N = 10, node 3 when N = 11, and node 0 when N = 12. Go from 10 to 11 memcached servers with hash % N and about 91% of lookups go to a server without the key. Nearly all the read load hits the database at once. Last.fm released libketama in 2007 to fix this for memcached clients.`,
      section: "rebalancing",
    },
    {
      id: "consistent-hashing",
      term: "Consistent hashing",
      def: `Picture the range of possible hash values as a ring, and hash both keys and nodes onto it. Each node owns one or more points called tokens, and a key belongs to the node at the first token clockwise from the key's hash.`,
      problem: `Caches and stores using hash mod N remap nearly every key when a server is added or removed.`,
      why: `A new node takes keys only from the arcs just before its tokens. From N to N + 1 nodes, about <strong>1/(N+1)</strong> of keys move on average, all to the new node. That's an average, not a guarantee for any node.<br><br>With <strong>one token per node</strong>, random arcs vary a lot. The largest often owns twice its fair share or more. In the rebalancing sandbox, one of 4 nodes owns about 55%, while another owns under 2%. When a node leaves, one neighbor takes all its load. For better balance, use many tokens per node (<a href="#/ch6/concepts/virtual-nodes">virtual nodes</a>) or choose token positions with an allocator.<br><br>People use "consistent hashing" in different ways. The book prefers "hash partitioning". "Consistent" here has nothing to do with replica or ACID consistency. The book calls random tokens per node, as in Cassandra and Ketama, partitioning proportionally to nodes. That's the closest match to Karger's original definition.`,
      ex: `Karger et al. described it in 1997 for web caches. It became the basis of Akamai's CDN. Amazon Dynamo used virtual nodes in 2007. Last.fm used libketama for memcached clients, and Cassandra uses tokens. Later options include rendezvous hashing, also called highest-random-weight hashing. Google's jump consistent hash (2014) doesn't store a ring, but can only add or remove buckets at the end. Maglev hashing (2016) is for load balancers.`,
      section: "rebalancing",
    },

    // --- rebalancing-strategies ---
    {
      id: "rebalancing-strategies",
      term: "Rebalancing strategies",
      def: `You can fix the total partition count and move whole partitions, or split and merge partitions as their sizes change. A third option keeps the number per node fixed and splits existing partitions when a node joins.`,
      problem: `Too few partitions and they get huge, limiting how many nodes you can use. Too many and per-partition overhead can dominate. With dynamic splitting, a new table starts with just one partition. Avoid hash mod N: it moves almost everything when the node count changes.`,
      why: `With a <strong>fixed number of partitions</strong>, you start with many more partitions than nodes. Keys stay in the same partitions and you move whole partitions between nodes. That's simple, but the count caps the number of useful nodes and is hard to change later.<br><br>With <strong>dynamic partitioning</strong>, partitions split when too big and merge when too small, so there's no up-front guess. Pre-split to avoid starting on a single node. Splitting by size won't fix sequential-key hot spots.<br><br>With <strong>partitioning proportionally to nodes</strong>, you fix the count per node. Existing partitions split when a node joins, so partition size stays roughly stable. Random boundaries require hashing, and random splits can be uneven. Many tokens or an allocator help.`,
      ex: `Riak, Elasticsearch, and Voldemort use fixed partition counts. Notion fixes its count at 480 logical shards. Redis Cluster has 16,384 slots and Couchbase has 1,024 vBuckets.<br><br>HBase, RethinkDB, MongoDB, and CockroachDB have dynamic partitions. HBase regions split at 10 GB by default. MongoDB uses chunks and CockroachDB uses ranges (512 MiB).<br><br>Cassandra and Ketama use partitions in proportion to nodes. Cassandra's <code>num_tokens</code> was 256 historically and is 16 since 4.0. Section 6.2 of the Dynamo paper describes a move from random tokens per node to equal-sized fixed partitions. That gave the best load balance and made bootstrapping and archival simpler.`,
      section: "rebalancing-strategies",
    },
    {
      id: "dynamic-partitioning",
      term: "Dynamic partitioning",
      def: `Partitions <strong>split</strong> when they get too big and <strong>merge</strong> with a neighbor when they get small, much like B-tree pages (Chapter 3). After a split, one half can move to another node.`,
      problem: `With a fixed count, you have to guess how much data you'll get. Partitions can end up too big to move cheaply or too small to justify their overhead. With key ranges, you'd have to keep adjusting the boundaries by hand.`,
      why: `The partition count follows the amount of data, so there's no up-front guess. This works with key ranges in HBase and RethinkDB, and with hashed keys in MongoDB since 2.4. A new table starts with one partition, so one node takes every write until the first split unless you use <a href="#/ch6/concepts/pre-splitting">pre-splitting</a>. With sequential keys, only the newest partition grows and splits. The hot spot just moves. When HBase splits a region, both new regions start on the parent's RegionServer. The balancer moves them later. Their files live in HDFS, so moving a region hands over the files instead of copying them.`,
      ex: `HBase regions split at a size threshold of 10 GB by default. The 2006 Bigtable paper describes tablets of roughly 100-200 MB. MongoDB chunks can use ranged or hashed keys. CockroachDB ranges split at 512 MiB by default or based on load, and merge when they're small. MongoDB has changed since the book: since 6.0.3, the balancer distributes data by size and no longer splits chunks automatically. The default chunk size was 64 MB and rose to 128 MB from 6.0.`,
      section: "rebalancing-strategies",
    },
    {
      id: "pre-splitting",
      term: "Pre-splitting",
      def: `Create partition boundaries while a table is still empty so writes spread across nodes from the start, as in HBase or MongoDB.`,
      problem: `With dynamic partitioning a new table begins as a single partition on a single node, which absorbs every write until enough data accumulates to split.`,
      why: `Pre-splitting gets around the single-node start if you know how the keys will be spread. It won't help if the keys always increase. They'll still pile up in the last range. Recent HBase policies split a table's first regions well below the 10 GB maximum. That softens the problem without solving it.`,
      ex: `Create HBase tables with explicit split keys. For a bulk load, sample the input to choose boundaries before loading. With a hashed shard key, MongoDB automatically creates initial chunks across the shards for an empty collection.`,
      section: "rebalancing-strategies",
    },
    {
      id: "virtual-nodes",
      term: "Virtual nodes (tokens per node)",
      def: `Each physical node owns many small hash ranges, or tokens, instead of one. The number per node is fixed, so the ranges shrink as nodes join.`,
      problem: `With one random range per node, some nodes get much more than others. A node that joins or leaves shifts load onto a single neighbor.`,
      why: `Many small ranges even out random sizes and spread a joining or failing node's work across many peers. Bigger machines can take more ranges. In the classic scheme, a new node splits randomly chosen ranges and takes half of each. With V random tokens per node, the spread in ownership drops roughly as 1/&radic;V. That's about 6% with 256 tokens and 25% with 16. That's why Cassandra's lower default relies on the token allocator added in 3.0 rather than randomness.`,
      ex: `Cassandra's <code>num_tokens</code> used to give each node 256 random tokens. Since 4.0 the default is 16, placed by the token allocator. Dynamo uses virtual nodes too. Riak also calls them "vnodes", but fixes the total count, or ring size. Cassandra fixes the count per node.`,
      section: "rebalancing-strategies",
    },

    // --- rebalancing-operations ---
    {
      id: "automatic-rebalancing",
      term: "Automatic vs manual rebalancing",
      def: `A system can plan and execute partition moves on its own, or propose a plan for an operator to approve. Fully automatic moves are convenient, but automatic failure detection can set off a <strong>cascading failure</strong>.`,
      problem: `Moving partitions competes with live traffic. Move them just because one node looks slow and you can overload the remaining nodes and the network.`,
      why: `An overloaded node responds slowly. Its peers time out and declare it dead, because a timeout can't tell slow from dead (Chapter 8). They take on its partitions, slow down, and get declared dead in turn. Automation saves work and reacts quickly. A safer pattern is to <strong>plan automatically</strong> but delay, throttle, or require approval for the moves. Making new replicas after a real failure is urgent. Evening out load can wait.`,
      ex: `The book describes Couchbase, Riak, and Voldemort proposing assignments that an administrator commits. Elasticsearch waits 1 minute by default before reallocating a departed node's shards and throttles recovery traffic. In Kafka, an operator reassigns partitions and can throttle replication. LinkedIn's Cruise Control automates the job with explicit goals. In the April 2011 EBS outage, an AWS network change cut many nodes off from their replicas. They all looked for space to re-mirror at once. That "re-mirroring storm" used up capacity in the Availability Zone.`,
      section: "rebalancing-operations",
    },

    // --- request-routing ---
    {
      id: "request-routing",
      term: "Request routing (service discovery)",
      def: `Request routing gets a request for key k to the node that currently owns k's partition. There are 3 paths: through any node, through a routing service with no data, or straight from the client to the owner.`,
      problem: `Partitions move, so clients need a reliable way to find the current owner. Hard-coded addresses can break on the first rebalance. Asking every node wastes work, and separate copies of the map can disagree.`,
      why: `Routing is service discovery with a stricter rule: everyone must agree on who owns each partition, even while the map changes. That's a consensus problem (Chapter 9). Routers can subscribe to updates from ZooKeeper, etcd, or MongoDB's config servers. With gossip, as in Cassandra or Riak, nodes pass updates to one another.<br><br>Cached maps sometimes go stale, so maps carry versions. The old owner must <strong>refuse requests for partitions it no longer owns</strong>. Otherwise it can acknowledge a write on a leftover copy and lose that write. A rejection or redirect tells the router to refresh and retry. Examples include Redis <code>MOVED</code> and <code>ASK</code>, MongoDB stale-version errors, and Kafka "not leader" errors. Node IP addresses rarely change, so DNS is enough for those.`,
      ex: `1. Contact <strong>any node</strong>, which serves the request or forwards it. Examples are Cassandra, Riak, and Elasticsearch coordinating nodes. Cassandra uses gossip, but its token-aware drivers usually go straight to a replica.<br><br>2. Use a partition-aware <strong>routing tier</strong> that holds no data, like MongoDB's mongos, Vitess's VTGate, or Couchbase's moxi in the book's era. Vitess keeps its topology in etcd, ZooKeeper, or Consul.<br><br>3. Use a <strong>partition-aware client</strong> that connects directly to the owner, as in Redis Cluster and Kafka.<br><br>ZooKeeper holds the map for HBase, SolrCloud, and pre-KRaft Kafka. Kafka replaced it with KRaft, which was production-ready in 3.3. Kafka removed ZooKeeper in 4.0. LinkedIn's Espresso uses Helix, which builds on ZooKeeper.`,
      section: "request-routing",
    },
    {
      id: "parallel-query-execution",
      term: "Parallel query execution (MPP)",
      def: `Massively parallel processing (MPP) databases break complex analytic queries with joins, filters, and aggregations into stages. Those stages run across many partitions at once, and the database combines the results.`,
      problem: `One partition is enough for a key lookup, but analytic queries touch most of the data. Running them through one node wouldn't scale.`,
      why: `Partitioning lets each partition scan and aggregate its own share. The database then combines the partial results. The same layout sends transactional lookups (OLTP) to one partition and spreads analytic scans (OLAP) across many.`,
      ex: `MPP data warehouses such as Teradata, Greenplum and Amazon Redshift. Chapter 10 covers the join and aggregation techniques.`,
      section: "request-routing",
    },
  ],

  // ------------------------------------------------------------------
  // CHEATSHEET
  // ------------------------------------------------------------------
  cheatsheet: [
    {
      title: "Three meanings of \"partitioning\" (and one that isn't)",
      type: "table",
      headers: ["Meaning", "What gets split", "Adds capacity?", "Example"],
      rows: [
        ["Horizontal partitioning / sharding (this chapter)", "Use a key to spread a dataset's rows or documents across machines", "Yes: storage and write throughput", "MongoDB shards, Cassandra, Spanner, Vitess"],
        ["Vertical partitioning", "Move whole tables or groups of columns to different databases", "Yes, until one table outgrows its machine", "Figma moved groups of tables to their own databases before sharding rows"],
        ["Single-node table partitioning", "Split one table into pieces on the same server", "No. You can skip unneeded partitions (partition pruning) or drop a month of data cheaply.", "PostgreSQL declarative partitioning, MySQL partitioned tables"],
        ["Network partition (Chapter 8)", "No data gets split. Nodes can't reach each other.", "Not applicable: it's a failure mode", "A switch failure splitting a cluster in two"],
      ],
      note: "Interviewers notice when these get mixed up. Say \"shard\" or \"partition the data by key\" when you mean horizontal partitioning.",
    },
    {
      title: "What each system calls a partition",
      type: "table",
      headers: ["System", "Name", "Worth knowing"],
      rows: [
        ["MongoDB, Elasticsearch, SolrCloud", "Shard", "Each Elasticsearch or Solr shard is a complete Lucene index over its own documents (document-partitioned)."],
        ["HBase", "Region", "Continuous range of row keys. Splits at 10 GB by default."],
        ["Bigtable", "Tablet", "Row range, roughly 100-200 MB in the 2006 paper"],
        ["Spanner", "Split", "Spanner splits and moves key ranges based on size and load."],
        ["CockroachDB", "Range", "512 MiB by default. One Raft group per range."],
        ["Cassandra", "Vnode / token range", "In Cassandra Query Language (CQL), a \"partition\" is the set of rows sharing one partition key."],
        ["Riak", "Vnode", "The ring size is fixed, so the partition count stays fixed too."],
        ["Couchbase", "vBucket", "1,024 vBuckets per bucket. Each vBucket moves as a unit."],
        ["Redis Cluster", "Hash slot", "16,384 slots. Pick a slot with CRC16(key) mod 16384."],
        ["DynamoDB", "Partition", "About 10 GB per partition. Each has 3,000 read capacity units (RCU) and 1,000 write capacity units (WCU)."],
        ["Kafka", "Partition", "An ordered log. Per-key order holds only within one partition."],
      ],
    },
    {
      title: "Key-range vs hash vs compound partitioning",
      type: "table",
      headers: ["", "Key-range", "Hash", "Compound (hash the entity, sort within)"],
      rows: [
        [`<span style="white-space:nowrap">Placement</span>`, "Store each continuous range of keys in sorted order.", "Hash the whole key. Store it in the partition for that range of hash values.", "Hash the partition key to place the row. The clustering or sort key orders rows inside."],
        [`<span style="white-space:nowrap">Distribution</span>`, "Can be uneven. Boundaries follow the data.", "Spreads distinct keys evenly.", "Spreads entities evenly, but one big entity makes one big partition."],
        ["Range scans on the key", "Fast: only scan the partitions that overlap the range.", "Ask every partition and merge the results (scatter-gather).", "Fast within one entity. A range across entities has to fan out."],
        ["Hot spots", "Sequential keys: timestamps, auto-increment, ObjectId, Snowflake, UUIDv7", "A single hot key", "A single hot entity, such as a celebrity or a very large tenant"],
        [`<span style="white-space:nowrap">Boundaries</span>`, "Follow the data. An admin sets them, or the database splits automatically.", "Evenly or pseudo-randomly spaced ranges of hash values", "Hash of the partition key"],
        [`<span style="white-space:nowrap">Examples</span>`, "Bigtable, HBase, MongoDB ranged sharding, Spanner, CockroachDB, TiKV", "Cassandra (Murmur3), MongoDB hashed sharding, Redis Cluster, DynamoDB, Riak", "Cassandra PRIMARY KEY ((a), b), DynamoDB partition key + sort key, Discord (channel_id, bucket)"],
        ["Pick it when", "Range scans matter and traffic is spread over the key space.", "Most queries look up one key, and keys are sequential or clustered.", "Most queries read one entity's records in order over a range."],
      ],
      note: "Pick a hash that stays the same across processes and versions: Murmur3, MD5, Fowler-Noll-Vo (FNV), or CRC16, for example. Avoid Java's Object.hashCode(), Ruby's Object#hash, and Python's str hash, which is randomized per process. The hash doesn't need to be cryptographic.",
    },
    {
      title: "Choosing a partition key",
      type: "list",
      items: [
        "<strong>Start with how you access the data</strong>, rather than the schema. Keep your frequent, latency-critical queries and transactions on one partition. Key them by the entity they target: user, tenant, device, or channel.",
        "Look for <strong>high cardinality</strong>: far more distinct key values than partitions. Status, country, or a boolean won't spread the load.",
        "Check for <strong>even access</strong> as well as even key counts. Look at the biggest tenant and the most-followed user.",
        "Don't start a range-partitioned key with a value that only increases: a timestamp, auto-increment ID, ObjectId, Snowflake, UUIDv7, or ULID. Hash it, put a well-spread value first, or reverse the bits.",
        "<strong>Limit the data per key</strong>. Give entities that keep growing a time bucket. Discord used channel_id plus a 10-day bucket.",
        "<strong>Co-locate</strong> records you read, join, or update together. Use tenant_id first everywhere, compound keys, Spanner interleaved tables, or Redis hash tags like <code>{user42}</code>.",
        "Choose a <strong>stable key</strong> early. Changing it later means moving every row.",
        "<strong>Know the cost</strong> of queries outside the partition key: they'll need to fan out or use a global index.",
      ],
    },
    {
      title: "Ways to handle hot spots",
      type: "list",
      items: [
        "<strong>Salt only the hot keys</strong>: <code>post:42</code> &rarr; <code>post:42#00</code> ... <code>#99</code>. Writes spread across up to k partitions. Reads fetch all k sub-keys and merge the results. Track which keys you split and into how many parts.",
        "Use a <strong>calculated suffix</strong> like hash(item_id) mod k instead of a random one. You still spread writes, and you can find a specific item without asking every partition.",
        "<strong>Combine writes</strong>: buffer increments in app servers and periodically apply the buffered increment \"+n\". Reads don't fan out, but counts lag and a crash loses the buffer.",
        "Read hot spots are easier. <strong>Cache hot reads</strong> in the app, Redis, DynamoDB Accelerator (DAX), or a content delivery network (CDN). Read from replicas as well.",
        "With <strong>request coalescing</strong>, concurrent identical reads share one database query. Discord does this in its data services. Facebook uses memcache leases to keep a flood of requests (a thundering herd) from hitting the database.",
        "Use a <strong>compound or time-bucketed key</strong>. Add a field with many distinct values, or use a time bucket to limit how large one entity's partition can get. Discord used channel_id plus a 10-day bucket.",
        "<strong>Handle the hot entity separately</strong>. Think of Twitter's hybrid fan-out for celebrities (Chapter 1), or a dedicated shard for a very large tenant.",
        "<strong>Denormalize</strong>: store popular data in several partitions so reads don't all hit the same one.",
        "<strong>Automatic split-for-heat</strong>, or load-based splitting, helps hot ranges. DynamoDB adaptive capacity and CockroachDB use it. It can't spread one key past a single partition's limit.",
      ],
    },
    {
      title: "Local and global secondary indexes",
      type: "table",
      headers: ["", "Local (by document)", "Global (by term)"],
      rows: [
        ["Index lives", "One index per partition, beside its documents.", "Separate from the data. Split by the indexed value or its hash."],
        ["Writes", "Cheap: writes touch one partition.", "Writes touch the data partition and every affected index partition: up to 2 per changed value."],
        ["Reads", "Ask every partition and merge the results, unless the query names the partition key.", "Ask one index partition, then fetch the documents."],
        ["Read latency", "A query that fans out waits for the slowest partition (tail amplification).", "One hop to query the index."],
        ["Freshness", "Always consistent with its documents", "DynamoDB global secondary indexes (GSIs) update in the background, so reads are only eventually consistent. Spanner and CockroachDB update synchronously."],
        ["Uniqueness constraints", "Can't make a non-partition-key column unique on its own. Can enforce uniqueness on a key that starts with the partition key.", "Can enforce uniqueness if the index updates synchronously."],
        ["Examples", "MongoDB, Elasticsearch, SolrCloud, Cassandra, Riak, VoltDB, DynamoDB local secondary index (LSI)", "DynamoDB GSI, Riak Search, Oracle (local or global), Spanner/CockroachDB (synchronous)"],
      ],
      note: "In DynamoDB, a local secondary index (LSI) uses the table's partition key and allows strongly consistent reads. You must create it with the table, and it has a 10 GB limit per partition-key value. A global secondary index (GSI) has its own partition key, and you can add it any time. It allows only eventually consistent reads. If it has too little capacity, it throttles writes to the base table.",
    },
    {
      title: "Rebalancing strategies",
      type: "table",
      headers: [`<span style="white-space:nowrap">Strategy</span>`, "What stays fixed", "When a node joins", "Examples", "Main pitfall"],
      rows: [
        [`<span style="white-space:nowrap">hash mod N</span> (anti-pattern)`, "Nothing: keys change placement when the node count N changes.", "About N/(N+1) of keys move, mostly between existing nodes.", "Naive memcached clients", "Nearly all the data moves, or a flood of cache misses hits the store."],
        [`<span style="white-space:nowrap">Fixed number</span> <span style="white-space:nowrap">of partitions</span>`, "Many more partitions than nodes. Keys stay in their partitions, which grow with the data.", "The new node takes whole partitions from every node. About 1/(N+1) of the data moves.", "Riak, Elasticsearch, Couchbase (1,024 vBuckets), Voldemort, Redis Cluster (16,384 slots), Notion (480 logical shards)", "The partition count caps the node count. Too few partitions make moves slow; too many add overhead."],
        [`<span style="white-space:nowrap">Dynamic</span>`, "Size thresholds keep partitions from growing too large: HBase 10 GB, CockroachDB 512 MiB.", "Some partitions move to the new node. The partition count follows the amount of data.", "HBase, Bigtable, RethinkDB, MongoDB (ranged and hashed), CockroachDB", "New tables start with one partition unless you pre-split. Sequential keys still create hot spots."],
        [`<span style="white-space:nowrap">Proportional</span> <span style="white-space:nowrap">to nodes</span>`, "The count per node stays fixed (Cassandra num_tokens). Partitions grow with data and shrink as nodes join.", "The new node splits about num_tokens random ranges and takes half of each.", "Cassandra (256 tokens, 16 since 4.0), Ketama", "Random splits need hash partitioning and give uneven results without many tokens or a token allocator."],
      ],
      note: "In the book, the old owner serves reads and writes for a partition until the transfer finishes. Some systems also send writes to the new owner during the move. Cassandra does this for a joining node's pending ranges. Don't assume both owners get writes in every system.",
    },
    {
      title: "Request routing",
      type: "table",
      headers: ["Approach", "Hops", "Who keeps the map", "Stale map handled by", "Examples"],
      rows: [
        ["Any node can forward", "Up to 2", "Every node shares updates by gossip.", "The receiving node forwards to the current owner.", "Cassandra, Riak, Elasticsearch coordinating nodes"],
        ["Routing tier", "2: client to router, then router to owner", "Routers get the map from config servers, ZooKeeper, or etcd.", "The shard rejects a stale version. The router refreshes and retries.", "MongoDB mongos, Vitess VTGate, Couchbase moxi (book era)"],
        ["Partition-aware client", "1", "The client library caches the map.", "MOVED, ASK, or \"not leader\" tells the client to refresh the map or follow a redirect.", "Redis Cluster, Kafka, Cassandra token-aware drivers"],
      ],
      note: "All three need one source of truth for the map, with versions. HBase, SolrCloud, and pre-KRaft Kafka use ZooKeeper. Espresso uses Helix, MongoDB uses config servers, and Kafka 3.3+ uses KRaft. Old owners must refuse requests for partitions they no longer own. Redis MOVED means ownership changed: update the map. ASK is a one-time redirect during a move. Leave the map as it is.",
    },
    {
      title: "Cross-partition operations",
      type: "note",
      body: `<p><strong>Start by keeping operations on one partition.</strong> Co-locate records by key: put tenant_id first everywhere, or use Spanner interleaved tables, Citus co-located tables, or Redis hash tags. You can also denormalize, storing copies so the read needs just one partition.</p>
<p>If a <strong>read</strong> has to span partitions, scatter-gather works, but each extra partition adds work and the slowest one sets the response time. Other options are a global index or a derived view that you keep up to date from a change stream (Chapters 11-12). Send heavy joins to a massively parallel processing (MPP) database or analytics store.</p>
<p>For <strong>writes</strong> across partitions, Spanner and CockroachDB have built-in two-phase commit (Chapter 9). It takes extra round trips and holds locks across the network. If the coordinator fails, the transaction can block. Or use a saga made of single-partition steps. It uses compensations to undo effects and idempotent retries so running a step again doesn't repeat its effect. A saga exposes intermediate states.</p>`,
    },
    {
      title: "Decision guide",
      type: "table",
      headers: ["If you need", "Do this", "And accept"],
      rows: [
        ["Range scans on a key, with access spread across the range", "Key-range partitioning", "A sequential value at the start of the key creates a hot spot."],
        ["Even load for single-key lookups", "Hash the key", "No efficient range scans on the key"],
        ["Ordered reads for one entity at scale: feeds, chat, or metrics", "Use a compound key: hash the entity, order rows by time, and group them into time buckets.", "Queries across entities have to ask multiple partitions."],
        ["Fast queries by a non-key attribute, with few writes", "A global index partitioned by the indexed value (term)", "Slower writes or background index updates that can leave reads stale."],
        ["Lots of writes and the occasional secondary-index query", "A local index partitioned by document", "Every index read fans out and merges results."],
        ["A unique non-key column, such as email or username", "Use a synchronous global index. Or map each value to its owner in a table, using a conditional write in the same transaction.", "A cross-partition write on every change"],
        ["Unpredictable data volume", "Dynamic partitioning, plus pre-splitting", "Without pre-splitting you start on one partition. Splits and merges still happen over time."],
        ["Predictable growth and simple operations", "Fix the count so you still have several partitions per node at the largest expected scale.", "Changing the count later is hard"],
        ["Relief for one hot key", "Salt it, combine writes, or cache reads", "Salting adds k-way reads and bookkeeping. Counts can lag when you combine writes."],
        ["Unique IDs across shards", "With hash partitioning, use time-ordered IDs such as Snowflake or UUIDv7. Or embed the logical shard in the ID, as Instagram does.", "If a time-ordered ID starts a range-partitioned key, it creates a hot spot."],
        ["\"Newest N\" lists or paging across all shards", "Use keyset (cursor) paging over a scatter-gather query, or a global view with time buckets.", "Each page fans out, or the view may lag."],
        ["A different partition key on a live system", "Feed the new layout with change data capture (CDC) and throttle the backfill. Compare shadow reads to verify it. Switch reads first, then writes. Replicate in reverse so you can roll back.", "A migration project that takes twice the storage until it's done."],
      ],
    },
    {
      title: "Formulas",
      type: "list",
      items: [
        "With <strong>hash mod N</strong>, adding a node moves about N/(N+1) of keys. That's about 91% when you go from 10 to 11 nodes. You only need to move the new node's fair share, about 1/(N+1), or 9% in that example. Removing a node from N moves about (N-1)/N of keys.",
        "<strong>Book example</strong>: 123456 mod 10 = 6, mod 11 = 3, mod 12 = 0.",
        "<strong>Scatter-gather tail latency</strong>: if each of n partitions is slow with probability p, P(query is slow) = 1 - (1 - p)<sup>n</sup>. With p = 1% and n = 100, that's about 63%.",
        "<strong>Token balance</strong>: with V random tokens per node, each node's share varies by roughly 1/&radic;V of the average. That's about 6% at 256 tokens and 25% at 16. That's why Cassandra uses a token allocator at the lower count.",
        "<strong>Salting</strong>: k sub-keys divide one key's write rate by k. With a random suffix, reading the total takes k requests. With a calculated suffix, one known item takes 1 request. Minimum k = hot key's rate / per-partition limit.",
        "<strong>Partition count</strong> &ge; max(peak throughput / per-partition throughput, largest expected node count &times; partitions per node).",
        "<strong>Global index write cost</strong>: 1 data partition plus up to 2 index partitions per changed value. Remove the old term from the index and add the new one.",
        "<strong>Two-phase commit</strong> takes 2 rounds no matter how many nodes take part. They act in parallel in each round. More participants mean locks on more machines and a greater chance one is slow or fails.",
      ],
    },
    {
      title: "Numbers worth remembering",
      type: "list",
      items: [
        "With hash mod N, about 91% of keys move going from 10 to 11 nodes, and 90% from 9 to 10. The new node's fair share is about 1/(N+1).",
        "Redis Cluster: 16,384 hash slots. Couchbase: 1,024 vBuckets per bucket.",
        "Cassandra's <code>num_tokens</code> was 256 and is 16 since 4.0. The token allocator dates to 3.0. Murmur3 tokens span -2<sup>63</sup> to 2<sup>63</sup>-1.",
        "HBase region split: 10 GB (<code>hbase.hregion.max.filesize</code>). Bigtable tablets: about 100-200 MB (2006 paper). CockroachDB ranges: 512 MiB.",
        "MongoDB's default chunk size was 64 MB and rose to 128 MB in 6.0. Since 6.0.3, MongoDB balances by data size and no longer auto-splits chunks.",
        "Each DynamoDB partition has 1,000 WCU, 3,000 RCU, and about 10 GB. A local secondary index (LSI) has a 10 GB item collection limit per partition-key value.",
        "Elasticsearch dropped from 5 primary shards by default to 1 in 7.0. It waits 1 minute after a node leaves before reallocating its shards.",
        "Kafka's KRaft was production-ready in 3.3 (2022). Kafka removed ZooKeeper mode in 4.0 (2025).",
        "Notion ran 480 logical shards on 32 physical Postgres databases, later 96. Instagram IDs use 41 bits for time, 13 for the logical shard, and 10 for the sequence.",
        "Discord keyed messages by (channel_id, 10-day bucket). In 2022 it moved from 177 Cassandra nodes to 72 ScyllaDB nodes. The 99th-percentile latency (p99) for reads of older messages fell from 40-125 ms to about 15 ms.",
      ],
    },
  ],

  // ------------------------------------------------------------------
  // INTERVIEW (grouped by deep-dive section)
  // ------------------------------------------------------------------
  interview: [
    // --- why-partition ---
    {
      id: "q08",
      q: "Why is partitioning usually combined with replication?",
      diff: "easy",
      section: "why-partition",
      a: `<p><strong>Partitioning</strong> and <strong>replication</strong> solve different problems. Partitioning spreads data and writes across machines so the system can hold more data and handle more writes than one machine could. <strong>Replication</strong> keeps copies, so a dead node loses no data and its partitions stay available. It also adds read capacity. With partitioning alone, every node is a single point of failure for its slice. Replication alone never grows past one machine's storage or write throughput.</p>
<ul>
<li><strong>Layout</strong>: give each partition, say, 3 replicas on different nodes, ideally in different racks or zones. Each node holds replicas of many partitions. In leader-based systems, a node is <strong>leader for some partitions and follower for others</strong>. This spreads write load and the blast radius of a failure. When a node dies, only the partitions it led need a new leader. Their followers sit on many different nodes.</li>
<li><strong>The two choices are mostly independent</strong>: any replication scheme can run per partition. MongoDB runs each shard as a single-leader replica set. Kafka has one leader broker per partition. CockroachDB runs a Raft group per range. Cassandra is leaderless: it writes each token range to as many replicas as the replication factor specifies, with no leader.</li>
<li><strong>Request path</strong>: route to the right partition first. For writes, go to that partition's leader, or to its replicas in a leaderless system. Reads go to the leader or, if you accept lag, to a follower.</li>
</ul>
<p>Spread the leaders evenly. If one node leads every partition, it handles every write. To keep leaders spread out, Kafka periodically moves leadership back to each partition's preferred replica.</p>`,
      followups: [
        "If a node dies, which partitions are affected and how fast do they recover?",
        "Why spread leaderships evenly instead of putting all leaders on the biggest machine?",
        "Can different partitions use different replication settings?",
      ],
      pitfalls: [
        "Saying replication scales writes",
        "Letting one node lead every partition",
        "Placing all replicas of a partition in the same rack or availability zone",
      ],
    },
    {
      id: "q-multitenant-sharding",
      q: "Design sharding for a multi-tenant SaaS (Slack/Notion-like) where the largest tenant is 10,000x the median.",
      diff: "hard",
      section: "why-partition",
      a: `<p>Start from the access pattern. Almost every query and transaction in a Slack- or Notion-style product is scoped to one workspace. So <strong>partition by tenant (workspace) ID</strong> and keep all of a tenant's data together. Most reads, joins and transactions then stay on one shard. Slack's original MySQL shards were per workspace. Notion partitioned its Postgres by workspace ID.</p>
<p><strong>Many logical shards on fewer physical databases.</strong> Map tenants to a fixed number of logical shards. Place several logical shards on each physical database. Notion uses 480 logical shards (Postgres schemas). It first placed 15 on each of 32 databases, and later 5 on each of 96. Rebalancing then means moving whole logical shards, never re-splitting data. Pick a count with many divisors: 480 divides evenly by 32, 40, 48 and 96. A routing layer maps tenant to logical shard to host. It can be a library or a proxy, such as Vitess's VTGate or Figma's DBProxy.</p>
<p><strong>IDs that carry the shard.</strong> Embedding the logical shard in every ID lets any service route without a lookup. Instagram's 64-bit IDs pack 41 bits of millisecond time, 13 bits of logical shard ID and a 10-bit sequence.</p>
<p><strong>The whale.</strong> At 10,000x the median, one tenant can outgrow a shard by itself:</p>
<ul>
<li>Use a <strong>directory</strong> (tenant to shard lookup) rather than a pure hash. You can then pin a whale to a dedicated shard and move it on its own.</li>
<li>If even a dedicated shard is too small, partition the whale by a secondary key. Use channel, page or project in a compound key <code>(tenant, sub-entity)</code>. Accept scatter-gather for its tenant-wide queries.</li>
<li>Protect everyone else with per-tenant rate limits and quotas (noisy neighbors).</li>
</ul>
<p><strong>Cross-tenant features</strong> don't fit the tenant key. Think of shared channels between workspaces, users who belong to many workspaces, global search and admin analytics. These features need global indexes, a separate service keyed differently, or derived data fed by change streams.</p>
<p><strong>Plan resharding from day one.</strong> Take a snapshot and copy the tenant's existing data to the target. Catch up through change data capture (CDC) or double-writes. Verify with row counts, checksums and shadow reads. Briefly stop the old shard from accepting writes, switch the routing entry, and delete the old copy after a grace period.</p>`,
      followups: [
        "How do you move one tenant to another shard with no downtime?",
        "How do you handle a feature that spans two tenants?",
        "How do you choose the logical shard count?",
        "How would you generate globally unique IDs that also tell you the shard (Instagram-style)?",
      ],
      pitfalls: [
        "Hashing by row ID (destroys tenant locality and makes every tenant query a scatter-gather)",
        "One physical database per tenant for millions of small tenants",
        "Ignoring the whale tenant until it melts one shard",
      ],
    },

    // --- key-range ---
    {
      id: "q-timeseries-partitioning",
      q: "Design the partitioning for a metrics store ingesting 1M readings/s from 200,000 devices. Most queries fetch one device over a time range; dashboards also show fleet-wide per-minute aggregates.",
      diff: "hard",
      section: "key-range",
      a: `<p><strong>Do the arithmetic first.</strong> 1M readings/s from 200,000 devices is 5 readings per device per second. That is about 432,000 rows per device per day. With replication factor 3, the cluster absorbs about 3M replica writes per second. Writes must be spread over every node all the time.</p>
<p><strong>Reject a timestamp-leading key.</strong> In a range-partitioned store, keying by time sends every write to the newest range. You get one hot partition that moves forward forever, while the rest serve only cold reads.</p>
<p><strong>Use a compound key</strong>: hash the partition key <code>(device_id, day)</code> to spread writes. Use <code>ts</code> as the clustering key, so rows in each partition are sorted by time. In Cassandra that is <code>PRIMARY KEY ((device_id, day), ts)</code>.</p>
<ul>
<li><strong>Writes</strong>: 200,000 devices give 200,000 active partitions at any moment, spread evenly by the hash. Cardinality is ample.</li>
<li><strong>The main query</strong> is "device X, last 6 hours". It reads one partition, or two across midnight, as a contiguous slice in time order. A week-long query reads 7 partitions in parallel.</li>
<li><strong>The bucket bounds partition size</strong>. At roughly 50 bytes per row, 432,000 rows take about 20 MB per device-day. That is under the commonly cited guideline of about 100 MB per Cassandra partition. A 10-day bucket would be about 200 MB. Discord chose 10 days for chat channels, which are far less dense. An hourly bucket would make a week-long query touch 168 partitions. Size the bucket from rows per device per bucket and the typical query span.</li>
<li><strong>Retention is cheap</strong>: data expires in whole buckets. Use TTL plus time-window compaction, or drop old buckets. There are no scattered deletes.</li>
</ul>
<p><strong>Fleet-wide dashboards</strong> must not scatter-gather raw data on every refresh. Maintain per-minute rollups as derived data with a stream processor (Chapter 11). Alternatively, load the data into a columnar store (Chapter 3). Serve dashboards from either one.</p>
<p><strong>Misbehaving devices</strong>: a device that sends 1,000x more data makes one oversized, hot partition. Rate-limit at ingestion, or give known-heavy devices smaller buckets or a suffix.</p>
<p><strong>Growth and other stores</strong>: use many partitions or vnodes per node, so adding nodes moves only a fair share. On HBase or Bigtable, the same shape is a row key of <code>device_id#ts</code>. Add a short hash prefix of the device ID if IDs are sequential, and pre-split the table. Ingestion then starts on every RegionServer.</p>`,
      followups: [
        "How do you choose the bucket size?",
        "One device suddenly sends 1,000x more data. What happens and what do you do?",
        "How do you delete data older than 90 days cheaply?",
        "How would the design change on HBase/Bigtable instead of Cassandra?",
      ],
      pitfalls: [
        "Partitioning by timestamp 'for efficient time ranges'",
        "Hashing the full (device, timestamp) key, which destroys per-device range scans",
        "Unbounded per-device partitions that grow forever",
        "Answering fleet dashboards with a scatter-gather over raw data",
      ],
    },
    {
      id: "q-sharded-ids",
      q: "How do you generate unique IDs in a sharded database, and how does the ID format interact with partitioning?",
      diff: "medium",
      section: "key-range",
      a: `<p><strong>Per-shard auto-increment collides</strong>: shard 1 and shard 2 both hand out id 1001. One classic patch is an offset and step per shard, using MySQL's <code>auto_increment_increment</code> and <code>auto_increment_offset</code>. This is rigid when the shard count changes. Another patch is a central ticket server. Flickr ran two MySQL ticket servers, one issuing odd and one even IDs, but that adds a service to every insert's path. Most designs instead generate IDs without coordination:</p>
<ul>
<li><strong>Random UUIDv4</strong> gives 122 random bits, no coordination and perfect spread. The costs are 128 bits per key and no time order. Random inserts also scatter across each shard's B-tree, hurting page and cache locality.</li>
<li><strong>Time-ordered IDs</strong> include Twitter's Snowflake, UUIDv7, ULID and MongoDB ObjectId. Snowflake has a 41-bit millisecond timestamp, 10-bit worker ID and 12-bit sequence. It allows up to 4,096 IDs per millisecond per worker. These IDs sort by creation time and append neatly to indexes. If a clock steps backwards, the generator must refuse or wait rather than reuse IDs. Each worker also needs a unique worker ID.</li>
<li><strong>IDs that carry the shard</strong> can be routed without a lookup. Instagram generates 64-bit IDs inside Postgres. Each packs 41 bits of time, 13 bits of logical shard ID and a 10-bit per-shard sequence. Any service can route a request from the ID alone. This works because rows never leave their logical shard. Logical shards move between machines instead.</li>
</ul>
<p><strong>The partitioning interaction is the part interviewers want.</strong> A time-ordered ID is a monotonically increasing key. If it leads the key in a <em>range</em>-partitioned store, every insert goes to the newest range. That moving hot spot affects HBase, Bigtable, Spanner, CockroachDB and MongoDB ranged sharding. Under <em>hash</em> partitioning, it spreads fine. Cassandra, DynamoDB and MongoDB hashed sharding work this way. So hash the ID for placement, lead the key with an entity (<code>(user_id, tweet_id)</code>), or use a random ID where only point lookups matter. Spanner's schema guidance recommends the last option.</p>`,
      followups: [
        "Why is a Snowflake ID a fine Cassandra partition key but a poor HBase row-key prefix?",
        "What should an ID generator do when the clock jumps backwards?",
        "How would you route a request if the ID did not encode its shard?",
      ],
      pitfalls: [
        "Per-shard auto-increment with no offsets (duplicate IDs across shards)",
        "Leading a range-partitioned key with a Snowflake ID, UUIDv7 or ObjectId",
        "Ignoring clock rollback in timestamp-based generators",
        "Treating UUIDv4 as free (it costs index locality and 16 bytes per key)",
      ],
    },

    // --- hash-partitioning ---
    {
      id: "q01",
      q: "When would you use hash-based vs key-range partitioning?",
      diff: "medium",
      section: "hash-partitioning",
      a: `<p>The choice depends on which queries must be cheap. It also depends on which access patterns could pile onto one partition.</p>
<ul>
<li><strong>Key-range</strong>: each partition owns a sorted, contiguous key range. Pick it when range scans over the key matter, such as "events between A and B" or prefix queries. Access must also be spread across the key space. The failure mode is a <strong>moving hot spot</strong>. If a growing value leads the key, every write lands in the newest range. Timestamps, auto-increment IDs, ObjectIds and Snowflake IDs all grow this way. Examples: Bigtable, HBase, MongoDB ranged sharding, Spanner, CockroachDB.</li>
<li><strong>Hash</strong>: each partition owns a range of hash values. Pick it when point lookups dominate and keys may be sequential or clustered. Distinct keys spread evenly with no tuning. The cost is that a range query on the key must ask every partition. Examples: Cassandra, MongoDB hashed sharding, Redis Cluster, DynamoDB.</li>
<li><strong>Compound, usually the real answer</strong>: hash the entity, then sort within it. Cassandra's <code>PRIMARY KEY ((user_id), ts)</code> and DynamoDB's partition key + sort key spread users evenly. They also allow efficient time ranges within each user. Cross-user ranges still scatter.</li>
</ul>
<p>Say two things explicitly. Hashing removes hot spots caused by the <em>key distribution</em>, not by one popular key. Every request for one key still hits one partition. Also, the hash must be stable across processes, such as Murmur3 or MD5. Don't use Java's <code>Object.hashCode()</code> or Python's <code>hash()</code> on strings.</p>
<p><strong>Worked example</strong>: chat messages. Hashing message IDs scatters a channel's history across the cluster. Ranging by time-ordered message ID makes the newest range hot. Discord used a compound key instead: <code>(channel_id, bucket)</code> clustered by <code>message_id</code>.</p>`,
      followups: [
        "Which would you pick for a chat app's messages?",
        "Does hashing fix a hot user?",
        "How would you run a range query over a hash-partitioned table?",
      ],
      pitfalls: [
        "Saying hashing eliminates hot spots (it cannot split a single hot key)",
        "Range-partitioning with a timestamp or auto-increment ID leading the key",
        "Using a language's built-in, per-process hash as the partitioner",
      ],
    },
    {
      id: "q-choose-partition-key",
      q: "What makes a good partition (shard) key? Walk through how you would pick one.",
      diff: "medium",
      section: "hash-partitioning",
      a: `<p><strong>Start from the access patterns, not the schema.</strong> List the most frequent and latency-critical queries and transactions. Choose the entity they are scoped to, such as user, tenant, device or channel. Each request can then be answered by one partition. Check the candidate against six tests:</p>
<ol>
<li><strong>Cardinality</strong>: you need far more distinct values than partitions. Status, country or a boolean can never spread over 100 partitions.</li>
<li><strong>Even access, not just even key counts</strong>: one tenant or celebrity can dominate even when keys are evenly spread. Look at the top values by traffic.</li>
<li><strong>No monotonically increasing prefix</strong> in a range-partitioned store. Timestamps, auto-increment IDs and ObjectIds put every new write on the newest range. Hash the prefix, add a spread attribute before it, or bit-reverse it.</li>
<li><strong>Bounded size per key value</strong>: an entity that grows forever needs a time bucket in the key.</li>
<li><strong>Co-location</strong>: data joined or updated together should share the key, so transactions stay single-partition. Options include compound keys, Redis hash tags, Figma's colos, and tenant_id first in every table.</li>
<li><strong>Stability</strong>: changing the key later means moving every row, so it is worth the up-front analysis.</li>
</ol>
<p><strong>Name the cost.</strong> Queries not scoped to the key become scatter-gather or need a global index. If two important queries need different keys, store two copies of the data, one under each key. Feed a derived table or global index from the write path or change data capture (CDC). That way neither query has to settle for a key that doesn't fit.</p>
<p><strong>Example</strong>: chat messages. The main query is "recent messages in channel X". Use <code>PRIMARY KEY ((channel_id, bucket), message_id)</code>. The channel provides locality, the time bucket bounds size, and the time-ordered message ID gives sorted reads.</p>`,
      followups: [
        "What if two important queries want different keys?",
        "How would you change the shard key of a live system?",
        "Why is a low-cardinality key like country or status a bad choice?",
      ],
      pitfalls: [
        "Choosing by schema convenience (the primary key) instead of the access pattern",
        "Low-cardinality keys (status, country, a boolean)",
        "A timestamp or auto-increment ID leading the key in a range-partitioned store",
        "Ignoring the biggest tenant",
      ],
    },
    {
      id: "q-cross-partition-ops",
      q: "Your sharded database needs a query that joins data living on two shards, or a transaction that updates rows on two shards. What are your options?",
      diff: "hard",
      section: "hash-partitioning",
      a: `<p><strong>First, avoid it by design.</strong> Co-locate data that is joined or updated together under the same partition key. Options include tenant_id first in every table, Spanner interleaved tables, Citus co-located tables, Figma's colos and Redis hash tags. Or denormalize so the read needs only one partition. Most mature sharded systems keep the overwhelming majority of operations single-partition this way.</p>
<p><strong>Reads that must span partitions:</strong></p>
<ul>
<li><strong>Scatter-gather</strong> has a coordinator merge the results. It is simple, but cost grows with the partition count. Latency is set by the slowest shard.</li>
<li><strong>A global secondary index or precomputed view</strong> is keyed by the other attribute and maintained from a change stream (Chapters 11-12). Reads become single-partition. The view lags.</li>
<li><strong>Ship the data to an analytics store</strong> (MPP warehouse) for heavy joins. Don't run those joins on the OLTP shards.</li>
</ul>
<p><strong>Writes that must span partitions:</strong></p>
<ul>
<li><strong>A distributed transaction with two-phase commit</strong> is one option (Chapter 9). Spanner and CockroachDB do this natively. You pay extra round trips and hold locks across the network. If the coordinator fails at the wrong moment, the transaction can block.</li>
<li><strong>A saga</strong> is a sequence of single-partition steps with compensating actions and idempotent retries. It avoids distributed locks. Readers can see intermediate states, such as money leaving account A before it reaches B. The design must tolerate those states.</li>
</ul>
<p>The trade-off to name is that co-location keeps most operations cheap. Everything else pays in latency, availability or consistency. If a cross-shard path becomes the hot path, take it as a sign that the partition key is wrong. Re-sharding may be cheaper than adding more machinery.</p>`,
      followups: [
        "Why does two-phase commit hurt availability?",
        "How would you enforce a uniqueness constraint across shards?",
        "When would you re-shard instead of adding cross-shard machinery?",
      ],
      pitfalls: [
        "Assuming a sharded database still gives cheap joins",
        "Proposing 2PC without naming its blocking and latency costs",
        "Forgetting that a saga exposes intermediate states to readers",
      ],
    },

    // --- hot-spots ---
    {
      id: "q02",
      q: "Describe the hot-key (celebrity) problem and mitigations.",
      diff: "medium",
      section: "hot-spots",
      a: `<p>Hash partitioning spreads <em>distinct</em> keys, but every request for the same key still goes to one partition. A celebrity's account, a viral post's like counter, a flash-sale product or one giant tenant can overload that partition. Meanwhile, the cluster average looks fine. Adding nodes doesn't help because one key never spans two partitions. Most databases can't compensate automatically, so the application must fix it.</p>
<p><strong>First ask: read-hot or write-hot?</strong></p>
<ul>
<li><strong>Read-hot</strong> is the easy kind. Cache with an application cache, Redis or a CDN, and read from replicas. Coalesce identical concurrent requests into one database query. Discord's data services are routed by channel ID and coalesce concurrent requests for the same row. Facebook's memcache leases stop thundering herds on a missing hot key.</li>
<li><strong>Write-hot</strong> needs the key itself to change:
<ul>
<li><strong>Salting</strong> splits the key into k sub-keys with a random suffix, such as <code>post:42#00</code> ... <code>#99</code>. Writes spread over up to k partitions. Every aggregate read then fetches all k sub-keys and merges them. You pay for k requests, the merge work, and the tail latency of the slowest request. A <strong>calculated suffix</strong> (hash(item) mod k) lets you find one specific item directly.</li>
<li><strong>Write combining</strong> batches increments in app servers and flushes "+n" periodically. There is no read fan-out, but counts lag and a crash loses buffered increments.</li>
<li><strong>A different data structure</strong>: sharded counters, or CRDT counters (Chapter 5).</li>
</ul></li>
</ul>
<p><strong>Salt only the hot keys.</strong> Salting everything multiplies read cost everywhere. You need a registry of which keys are split and into how many sub-keys. You also need a way to move a key between split and unsplit.</p>
<p><strong>Find them before they page you.</strong> Per-node and per-table averages hide one hot key, so measure per key. Sample requests and keep top-N counters. Heavy-hitter sketches make this cheap at high rates. Alert on per-partition utilization rather than cluster averages. Use built-in tools where they exist, such as CloudWatch Contributor Insights for DynamoDB or Bigtable's Key Visualizer heatmaps.</p>
<p><strong>Know the limits.</strong> DynamoDB enforces about 1,000 WCU and 3,000 RCU per partition, whatever the table's total. It documents write sharding as the fix. Modern systems split hot ranges automatically, including DynamoDB split for heat and CockroachDB load-based splitting. That helps hot ranges but cannot split one key. Sometimes the cleanest fix is to special-case the entity, as in Twitter's hybrid fan-out for celebrities (Chapter 1).</p>`,
      followups: [
        "Random vs calculated suffix?",
        "How do reads find all the sub-keys?",
        "How do you detect hot keys before they cause an outage?",
      ],
      pitfalls: [
        "Salting every key",
        "Thinking more nodes or a better hash fixes one hot key",
        "Forgetting the read cost of k sub-keys",
      ],
    },
    {
      id: "q-dynamodb-throttling",
      q: "A DynamoDB table throttles writes even though consumed capacity is far below the table's provisioned total. Diagnose and fix.",
      diff: "medium",
      section: "hot-spots",
      a: `<p><strong>Diagnosis: a hot partition.</strong> DynamoDB enforces throughput <em>per partition</em>, about 1,000 WCU and 3,000 RCU each. These limits apply whatever the table total is. Traffic may concentrate on one partition key, such as a date, one big tenant, a <code>status=open</code> key or a viral item. That partition then throttles while the table-wide average looks healthy. Adaptive capacity and split for heat can isolate busy items onto their own partitions. A single key still can never exceed one partition's limit.</p>
<p><strong>Confirm it</strong> with CloudWatch Contributor Insights for DynamoDB. It shows the most-accessed and most-throttled keys. Per-table metrics alone will hide the problem.</p>
<p><strong>Fixes, from cheapest:</strong></p>
<ul>
<li><strong>Check the GSIs.</strong> An under-provisioned or skewed global secondary index applies back-pressure that throttles writes to the base table. A hot or low-cardinality GSI key, such as status or date, can be the real culprit.</li>
<li><strong>Batch or aggregate writes</strong> to the hot item. For example, combine increments in the application.</li>
<li><strong>Cache hot reads</strong> with DAX or an application cache, if reads are part of the problem.</li>
<li><strong>Write sharding</strong> adds a suffix to the key. A random suffix gives the best spread, but reads must query every suffix and merge. A calculated suffix, hash of an attribute mod k, lets a known item be read directly. Size k from the hot key's rate divided by the per-partition limit, with headroom.</li>
<li><strong>Redesign the key</strong> with higher cardinality. For example, use <code>tenant#day</code> instead of <code>day</code>.</li>
</ul>
<p>Switching to on-demand capacity doesn't remove the problem. Per-partition limits still apply.</p>`,
      followups: [
        "How do you read a total when writes are sharded across 10 suffixes?",
        "Random vs calculated suffix?",
        "Why can a GSI throttle writes to the base table?",
        "Does on-demand capacity mode remove the problem?",
      ],
      pitfalls: [
        "'Just raise provisioned capacity'",
        "Assuming on-demand mode has no per-partition limits",
        "Salting every key instead of the few hot ones",
      ],
    },
    {
      id: "q06",
      q: "How would you design the partitioning for Twitter?",
      diff: "hard",
      section: "hot-spots",
      a: `<p>Partition each dataset by the key its main query is scoped to. Then deal with the skew that a social graph guarantees.</p>
<ul>
<li><strong>Tweets</strong>: hash-partition by tweet ID. Snowflake-style IDs are time-ordered, so never range-partition by them. Otherwise, every new tweet lands on the newest range. If "a user's tweets in order" is a main query, keep a separate user-timeline table. Give it a compound key <code>(user_id, bucket)</code> clustered by tweet ID.</li>
<li><strong>Home timelines</strong> are the fan-out cache. Partition them by the timeline owner's user ID, so reading your timeline touches one partition.</li>
<li><strong>Follow graph</strong>: store both directions as two tables, <code>followers(user_id &rarr; follower_ids)</code> and <code>following(user_id &rarr; followee_ids)</code>. Partition each table by its own user ID. Both "who follows X" and "whom does X follow" become single-partition reads. A follow writes to two partitions, usually asynchronously with idempotent retries.</li>
<li><strong>Celebrities</strong>: a few accounts have tens of millions of followers. Fan-out on write for their tweets means tens of millions of timeline writes per tweet. Use the hybrid from Chapter 1. Fan out normal users' tweets on write, and merge celebrities' tweets into the timeline at read time. Celebrity follower lists are also oversized partitions, so split them into buckets.</li>
<li><strong>Counters on viral tweets</strong>: likes and retweets on one tweet are a single hot key. Use sharded counters (salting) or write combining in front of the store, and cache the reads.</li>
<li><strong>Search and hashtags</strong>: a term-partitioned inverted index makes a hashtag lookup one partition. It also makes trending tags hot spots. Elasticsearch-style search clusters are document-partitioned and scatter-gather every query. Either way, search is a separate system fed from the tweet stream.</li>
<li><strong>Users and usernames</strong>: partition profiles by user ID. Unique usernames need a global index or a username-to-ID table written with a conditional insert.</li>
</ul>
<p>Close with growth. Keep many partitions per node, so adding capacity moves a fair share. Route requests through a partition-aware layer.</p>`,
      followups: [
        "How do you count likes on a viral tweet?",
        "How would you store a celebrity's follower list?",
        "Why not range-partition tweets by their time-ordered IDs?",
      ],
      pitfalls: [
        "Range-partitioning tweets by ID",
        "Storing only one direction of the follow graph",
        "Fan-out on write for every account, including celebrities",
        "Calling Elasticsearch a term-partitioned (global) index",
      ],
    },

    // --- secondary-indexes ---
    {
      id: "q03",
      q: "Explain local vs global secondary indexes on partitioned data.",
      diff: "hard",
      section: "secondary-indexes",
      a: `<p>A secondary index finds records by something other than the partition key, such as "all red cars". The value "red" appears on every partition. There are two ways to partition the index itself:</p>
<ul>
<li><strong>Local (document-partitioned)</strong>: each partition indexes only its own documents. A write touches one partition, and the index is always consistent with its data. Unless a query also names the partition key, it must <strong>scatter-gather</strong>: ask every partition and merge the results. Cost grows with the partition count, and latency is set by the slowest partition. This is tail latency amplification, and parallelism doesn't fix it. With the partition key, one partition can answer. Examples: MongoDB, Elasticsearch, SolrCloud, Cassandra, Riak, VoltDB, and DynamoDB local secondary indexes (LSIs).</li>
<li><strong>Global (term-partitioned)</strong>: one index covers all data and is partitioned by the indexed value. Partition by term for range scans, or by hash of the term for spread. A query reads one index partition. A write may touch several remote index partitions. Repainting a car red to silver updates the data partition plus the "red" and "silver" index partitions. Keeping that atomic needs a distributed transaction, so many systems update the index <strong>asynchronously</strong>. DynamoDB global secondary indexes (GSIs) are asynchronous and support only eventually consistent reads. Spanner and CockroachDB maintain global indexes inside the same transaction instead. Reads are fresh, but writes are slower.</li>
</ul>
<p><strong>Uniqueness</strong> is a deciding factor. Two partitions with local indexes can each accept the same email. So a unique constraint on a non-partition-key column needs a synchronously updated global index. Another option is a separate uniqueness record written with a conditional write. The exception is a unique key that includes the partition key, which can be checked locally. That's why MongoDB only allows unique indexes on a sharded collection when they are prefixed by the shard key.</p>
<p><strong>Rule of thumb</strong>: use local indexes for write-heavy data with occasional secondary queries. Use global indexes for read-heavy secondary lookups, accepting slower or stale index writes.</p>`,
      followups: [
        "Which would you use for a unique email?",
        "What happens to a repaint that changes an indexed value?",
        "How would you keep a global index fresh without distributed transactions?",
      ],
      pitfalls: [
        "Assuming GSI reads can be strongly consistent",
        "Calling local indexes 'faster' without saying reads become scatter-gather",
        "Saying all global indexes are eventually consistent (Spanner and CockroachDB are synchronous)",
      ],
    },
    {
      id: "q-gsi-stale-read",
      q: "A user changes their email address, immediately signs in with the new one, and the lookup (a global secondary index on email) says 'no such user'. Explain and design a fix.",
      diff: "medium",
      section: "secondary-indexes",
      a: `<p><strong>What happened.</strong> A global (term-partitioned) index lives on different partitions from the user record. Keeping it in sync atomically would need a distributed transaction. Many systems update it asynchronously instead. DynamoDB GSIs, for example, support only eventually consistent reads. The sign-in lookup reached the index partition for the new email before the index update did. That is a <strong>read-your-writes violation on the index</strong>: the user's own write isn't visible to them yet. Propagation is usually fast, but there is no bound to rely on.</p>
<p><strong>Fixes:</strong></p>
<ul>
<li><strong>Make the lookup table explicit and transactional.</strong> Maintain an <code>email &rarr; user_id</code> table and update it in the same transaction as the profile change. Delete the old email item, insert the new one with a "must not exist" condition, and update the user. In DynamoDB that is <code>TransactWriteItems</code>. This also <strong>enforces uniqueness</strong>, which a GSI cannot.</li>
<li><strong>Use a database with transactional global indexes</strong>, such as Spanner or CockroachDB. Accept a cross-partition commit on every email change.</li>
<li><strong>Patch the flow</strong>: right after a change, keep using the user ID from the session, or retry the lookup briefly. That hides the symptom only for this path.</li>
</ul>
<p>A local index would be fresh, but email isn't the partition key. Every sign-in would therefore scatter-gather across all partitions. That is the wrong trade for the hottest read in the system.</p>`,
      followups: [
        "How would you enforce that emails are unique?",
        "What does a synchronous global index cost per write?",
        "How would you detect how far behind the index is?",
      ],
      pitfalls: [
        "Assuming GSIs support strongly consistent reads",
        "Proposing a local index without mentioning scatter-gather on every login",
        "Ignoring uniqueness",
      ],
    },
    {
      id: "q-scatter-gather-topk",
      q: "Orders are sharded by customer ID across 64 shards. An admin page lists the 50 most recent orders across all customers, with paging. How do you serve it, and what breaks at scale?",
      diff: "medium",
      section: "secondary-indexes",
      a: `<p><strong>The direct answer is scatter-gather.</strong> Send <code>ORDER BY created_at DESC LIMIT 50</code> to every shard. Merge the 64 sorted lists and keep the top 50. Each shard must return its own top 50, not 50/64. The newest 50 orders could all live on one shard.</p>
<p><strong>What breaks as it grows:</strong></p>
<ul>
<li><strong>Cost and tail latency.</strong> Every page view is 64 queries, and the page waits for the slowest shard. One shard in a GC pause or compaction slows every request. This is tail latency amplification (Chapter 1).</li>
<li><strong>Deep pages.</strong> With OFFSET, page 100 makes every shard produce its first 5,000 rows. The coordinator must merge 320,000 rows to keep 50. Elasticsearch refuses <code>from + size</code> beyond 10,000 by default for this reason. Use <strong>keyset (cursor) paging</strong> instead. Pass the last row's <code>(created_at, order_id)</code> and ask each shard for the next 50 after it. Every page then costs the same.</li>
<li><strong>Partial failure.</strong> If one shard times out, fail the page or return results explicitly marked partial. Silently skipping a shard returns a wrong list.</li>
</ul>
<p><strong>At scale, query a global view of orders keyed by time.</strong> Use a global secondary index on <code>created_at</code> or feed a "recent orders" table from a change stream, as Chapters 11 and 12 describe. The admin query then reads one place, at the price of a lagging view. Don't key that view by time alone, or every new order lands on one partition. For example, use the bucket key <code>(day, hash(order_id) mod 8)</code> and merge the 8 buckets on read. For heavy ad-hoc reporting, ship orders to an analytics warehouse rather than querying the OLTP shards.</p>`,
      followups: [
        "Why must each shard return the full LIMIT rather than LIMIT divided by the shard count?",
        "How does keyset paging avoid the deep-offset cost?",
        "How would you keep the global recent-orders view from becoming a hot spot?",
      ],
      pitfalls: [
        "Asking each shard for LIMIT / N rows",
        "OFFSET paging over a scatter-gather",
        "Ignoring the slowest shard and partial failures",
        "A global index keyed only by timestamp (a new hot spot)",
      ],
    },

    // --- rebalancing ---
    {
      id: "q07",
      q: "What is consistent hashing and why is it useful?",
      diff: "medium",
      section: "rebalancing",
      a: `<p><strong>Consistent hashing keeps most keys in place when the node count changes.</strong> With node = hash(key) mod N, changing N moves almost every key. Going from N to N+1 nodes moves about N/(N+1) of them, mostly between nodes that were already there. For a cache tier, that is a near-total miss storm.</p>
<p><strong>How it works</strong>: hash both keys and nodes onto the same ring, or hash space. Each node owns one or more points, called tokens. A key belongs to the first token clockwise from its hash. A new node takes over only the arcs just before its tokens. Going from N to N+1 nodes then moves about <strong>1/(N+1)</strong> of the keys, all to the new node. Removing a node hands only its arcs to its successors.</p>
<p><strong>Caveats a strong answer includes:</strong></p>
<ul>
<li><strong>One token per node gives very uneven load</strong> because arcs between random points vary a lot. A leaving node also dumps its whole load on one neighbor. The fix is many tokens per node, called <strong>virtual nodes</strong>, or a token allocator. Examples include Dynamo, Cassandra's <code>num_tokens</code> and ketama-style memcached clients. "1/(N+1)" is an average, not a per-node guarantee.</li>
<li><strong>Terminology</strong>: the term is used inconsistently. The book prefers "hash partitioning". The word "consistent" has nothing to do with replica consistency or ACID.</li>
<li><strong>Alternatives</strong>: rendezvous hashing, also called highest-random-weight hashing, ranks nodes by hash(key, node). Google's jump consistent hash needs no stored ring, but only adds or removes the last bucket. Maglev hashing builds a lookup table for load balancers. Bounded-load variants cap each server at (1 + &epsilon;) times the average.</li>
</ul>
<p>Karger et al. introduced it for web caches in 1997. That work became the basis of Akamai. Amazon's Dynamo (2007) and Last.fm's libketama (2007) brought it to databases and memcached.</p>`,
      followups: [
        "Why virtual nodes?",
        "How does jump hash differ from a ring?",
        "What happens to load when a node with one token leaves?",
      ],
      pitfalls: [
        "Claiming zero keys move",
        "Saying 1/N of keys move when going from N to N+1 nodes",
        "Assuming consistent hashing alone guarantees even load",
        "Confusing 'consistent' with replica consistency",
      ],
    },
    {
      id: "q-mod-n-cache",
      q: "Your memcached tier routes keys with hash(key) % N. You add one server to a pool of 9 and the database falls over. Explain why and how to fix it.",
      diff: "medium",
      section: "rebalancing",
      a: `<p><strong>Why.</strong> A key keeps its server only if hash mod 9 equals hash mod 10. This holds for about 1 key in 10. Adding the 10th server therefore sends about <strong>90% of lookups</strong> to a server that doesn't have the key. A near-total miss storm then lands on the database at once. There are often many concurrent misses for the same popular keys, a thundering herd.</p>
<p><strong>Fix the placement</strong> so only about 1/(N+1) of keys move:</p>
<ul>
<li><strong>Consistent hashing with many virtual nodes per server</strong> makes the new server take a small slice from every existing one. Ketama-style clients place on the order of 100-200 points per server.</li>
<li>Or use a <strong>fixed set of slots</strong> mapped to servers, like Redis Cluster's 16,384 slots. Hash mod a fixed number is fine. Taking the hash mod the server count is what hurts.</li>
<li>Other alternatives are rendezvous hashing and jump consistent hash.</li>
</ul>
<p><strong>Fix the operations</strong>, because even 10% of keys moving is a spike:</p>
<ul>
<li>Add capacity gradually. Warm new servers by copying hot keys or sending shadow traffic before cut-over.</li>
<li>Protect the database with request coalescing, so only one miss per key goes through. Facebook-style <strong>leases</strong> let one client refill a missing key while others wait or get slightly stale data. Add rate limits or load shedding.</li>
<li>Remove servers the same careful way. A crashed server is an unplanned version of the same event.</li>
</ul>`,
      followups: [
        "How many virtual nodes per server, and why?",
        "Jump hash vs ring: when would you pick each?",
        "How do you remove a server safely?",
        "Even with 10% of keys moving, the DB struggles. What else can you do?",
      ],
      pitfalls: [
        "Claiming consistent hashing moves no keys",
        "Using one token per server (very uneven load)",
        "Ignoring the thundering herd on the database",
      ],
    },

    // --- rebalancing-strategies ---
    {
      id: "q04",
      q: "How does rebalancing work without taking the cluster down?",
      diff: "hard",
      section: "rebalancing-strategies",
      a: `<p><strong>The goals</strong> are fair load afterwards, reads and writes served throughout, and no more data movement than necessary. Rule out <strong>hash mod N</strong> first. It ties placement to the node count, so adding a node moves about N/(N+1) of all keys.</p>
<p><strong>Three workable strategies:</strong></p>
<ol>
<li><strong>Fixed number of partitions</strong>, with many more partitions than nodes. For example, use 1,000 partitions for 10 nodes. The key-to-partition mapping never changes. A new node takes a few whole partitions from every existing node. Examples: Riak, Elasticsearch, Couchbase (1,024 vBuckets), Voldemort, Redis Cluster (16,384 slots). The pitfall is that the count is chosen up front and caps the node count.</li>
<li><strong>Dynamic partitioning</strong> splits a partition when it exceeds a size threshold, such as 10 GB in HBase. It merges small partitions, and one half can move to another node. Examples: HBase, RethinkDB, MongoDB (ranged and hashed). A new table starts as one partition on one node, so pre-split it. Also, size-based splits don't fix sequential-key hot spots.</li>
<li><strong>Partitions proportional to nodes</strong> keeps a fixed number of token ranges per node. A joining node splits randomly chosen ranges and takes half of each. Cassandra used 256 tokens per node. Version 4.0 lowered the default to 16 with a token-allocation algorithm. This strategy needs hash partitioning.</li>
</ol>
<p><strong>Staying online during a move.</strong> The old owner keeps serving reads and writes while the partition is copied. The details vary by system. One approach is to copy a snapshot, then stream the changes that happened during the copy from the log. Briefly fence writes so the old owner won't accept them, then switch the routing map. Kafka adds the new replica and moves leadership. Redis Cluster migrates key by key and answers <code>ASK</code> redirects meanwhile. Cassandra treats the joining node's ranges as pending and sends it writes while it streams. Delete the source copy only after cut-over and a grace period.</p>
<p><strong>Who triggers it</strong>: fully automatic rebalancing plus automatic failure detection can cascade. Most systems therefore delay or throttle moves, or require an operator to approve large ones.</p>`,
      followups: [
        "Why not hash mod N?",
        "What goes wrong if rebalancing is automatic?",
        "How does the router learn the partition moved?",
      ],
      pitfalls: [
        "Deleting the source copy before cut-over",
        "Claiming every system writes to old and new owners during a move",
        "One partition per node (cannot rebalance without splitting)",
      ],
    },
    {
      id: "q-partition-count",
      q: "How do you choose the number of partitions for a new Kafka topic, Elasticsearch index, or sharded table?",
      diff: "medium",
      section: "rebalancing-strategies",
      a: `<p>In a fixed-partition system, the count is a long-term decision. It caps parallelism and the number of nodes you can usefully spread over. It is also hard to change later.</p>
<p><strong>Size from both ends:</strong></p>
<ul>
<li><strong>Throughput floor</strong>: partitions &ge; peak target throughput / measured per-partition throughput. For Kafka, also allow the maximum consumer parallelism you'll want in a group.</li>
<li><strong>Growth floor</strong>: plan for several partitions per node at the largest cluster you expect. A new node can then take a fair share, and failures spread across many peers.</li>
<li><strong>Overhead ceiling</strong>: each partition costs file handles, memory, metadata, leader elections and recovery work. Elasticsearch warns against oversharding. Elastic's sizing guidance suggests shards of roughly 10-50 GB.</li>
</ul>
<p><strong>Too few</strong> partitions means you can't scale out. Each partition is huge, so moves and recoveries are slow. <strong>Too many</strong> means overhead and coordination dominate on a small cluster.</p>
<p><strong>Changing later hurts.</strong> An Elasticsearch index's primary shard count is fixed at creation. Changing it needs split, shrink or reindex into a new index. Adding partitions to a Kafka topic changes which partition a key hashes to. That breaks per-key ordering for keyed topics. Sharded databases need a re-shard.</p>
<p><strong>Pick a count with many divisors</strong> so it spreads evenly over many cluster sizes. Notion chose 480 logical shards, which divides evenly over 32, 40, 48 or 96 hosts. If data volume is genuinely unpredictable, prefer a dynamically partitioned system such as HBase, CockroachDB or MongoDB, and pre-split.</p>`,
      followups: [
        "What happens to per-key ordering if you add partitions to a Kafka topic?",
        "Why 480 rather than 500?",
        "When would dynamic partitioning be a better choice?",
      ],
      pitfalls: [
        "One partition per node (cannot rebalance without splitting)",
        "Thousands of tiny shards per node",
        "Assuming the count can be changed for free later",
      ],
    },

    // --- rebalancing-operations ---
    {
      id: "q-auto-rebalance",
      q: "Should rebalancing be fully automatic? Argue both sides and say what you would build.",
      diff: "medium",
      section: "rebalancing-operations",
      a: `<p><strong>Use automatic planning with guarded execution.</strong> Automation reduces operational toil and reacts quickly to growth and hot spots. It also avoids 3 a.m. pages to move a partition. DynamoDB, Spanner and CockroachDB rebalance continuously and automatically.</p>
<p><strong>Against full automation</strong>, moving data is expensive and unpredictable. It competes with production traffic for network and disk. Combined with automatic failure detection, it can cascade. A slow node is declared dead, and its load moves onto the others. They slow down and are declared dead too. A timeout cannot tell slow from dead (Chapter 8). AWS's 2011 EBS outage is the classic example of automated recovery amplifying a failure. Many nodes lost their replicas at once and all tried to re-mirror at the same time. This "re-mirroring storm" exhausted capacity in the Availability Zone.</p>
<p><strong>The design needs careful execution:</strong></p>
<ul>
<li><strong>Delay before reacting to a departure</strong>, so a restart or GC pause doesn't trigger a full move. Elasticsearch waits 1 minute by default.</li>
<li><strong>Throttle</strong> bytes per second and concurrent moves per node. Schedule balancing windows off-peak.</li>
<li><strong>Add hysteresis</strong>: ignore small imbalances. Move data only when skew exceeds a threshold.</li>
<li><strong>Separate the two jobs</strong>. Re-replicating under-replicated data after a real failure is urgent for durability. Evening out load is optional and can wait.</li>
<li><strong>Require human approval for large plans</strong>. Couchbase, Riak and Voldemort generate a plan that an admin commits. Kafka with Cruise Control is the goal-based automated version.</li>
</ul>`,
      followups: [
        "How do you tell a dead node from a slow one?",
        "How would you size the throttle?",
        "What metrics would page a human before a big move?",
      ],
      pitfalls: [
        "'Automatic is always better'",
        "Treating rebalancing as free",
        "No distinction between re-replication and load balancing",
      ],
    },
    {
      id: "q-live-resharding",
      q: "A single Postgres database (or a sharded one with the wrong shard key) must be re-partitioned without downtime. How do you do it?",
      diff: "hard",
      section: "rebalancing-operations",
      a: `<p><strong>First say what kind of change it is.</strong> If the key → partition function stays the same and you only need more machines, it is an ordinary rebalance. Move whole logical shards to new hosts. That is the payoff of creating many logical shards up front. The function itself changes with first-time sharding, a new partition key or split partitions. In those cases, nearly every row moves. You need an online migration between two live layouts.</p>
<ol>
<li><strong>Prepare.</strong> Route all data access through one layer, such as a data-access library or a proxy like Vitess's VTGate. The switch then becomes a configuration change. Make sure every table carries the new key. For example, add <code>tenant_id</code> to child tables first. Log queries that lack the new key. They become scatter-gather or cross-shard transactions after the move, so fix them now.</li>
<li><strong>Keep the new layout current.</strong> Prefer consuming the old database's change stream through logical replication, binlog or CDC, rather than application dual-writes. This gives one source of truth and avoids divergence when one of two writes fails.</li>
<li><strong>Backfill</strong> history in throttled batches. Apply changes idempotently, so retrying a change doesn't repeat its effect. Check versions so a backfilled row never overwrites a newer change from the stream.</li>
<li><strong>Verify</strong> with counts and checksums per shard. Add shadow reads that query both layouts and log differences. Continue until the mismatch rate is zero.</li>
<li><strong>Cut over</strong> reads first behind a flag. Then fence writes briefly: stop writes on the old layout, wait for replication lag to reach zero, flip routing and resume. The window is seconds because the new layout was already current.</li>
<li><strong>Keep a way back.</strong> Replicate new → old for a period so you can roll back. Delete the old copy only after a grace period.</li>
</ol>
<p><strong>Things that bite</strong>: per-database ID sequences collide across shards, so switch to globally unique IDs first. Uniqueness constraints may no longer fit within one shard. The backfill also adds load on production. Notion's 2021 sharding ran double-write, backfill, verify and switch-over phases. Vitess's Reshard workflow automates copy, binlog catch-up, VDiff verification and traffic switching, with reverse replication for rollback.</p>`,
      followups: [
        "Why prefer change data capture over dual writes from the application?",
        "How do you keep the cut-over window down to seconds?",
        "How would you roll back an hour after cut-over?",
        "Which queries break when the shard key changes?",
      ],
      pitfalls: [
        "Application dual-writes with no plan for one write succeeding and the other failing",
        "Cutting over without verification",
        "Deleting the old copy at cut-over",
        "Letting the backfill overwrite newer writes",
      ],
    },

    // --- request-routing ---
    {
      id: "q05",
      q: "How does a client know which partition to contact?",
      diff: "medium",
      section: "request-routing",
      a: `<p>There are three patterns. They differ in hop count and in where routing knowledge lives:</p>
<ul>
<li><strong>Any node forwards</strong>, taking up to 2 hops. The client contacts any node, which serves the request or forwards it to the owner. Cassandra and Riak spread the map by gossip. Cassandra drivers usually add token-aware routing to skip the extra hop. Elasticsearch coordinating nodes work this way.</li>
<li><strong>A routing tier</strong> takes 2 hops. It is a partition-aware proxy that holds no data. MongoDB's mongos gets its routing table from the config servers. Vitess's VTGate gets topology information from etcd, ZooKeeper or Consul. Couchbase used moxi in the book's era.</li>
<li><strong>A partition-aware client</strong> takes 1 hop. The client library caches the map and connects to the owner. Redis Cluster clients cache the slot map. Kafka clients fetch partition-leader metadata from any broker.</li>
</ul>
<p><strong>The hard part is agreeing on the map</strong> while partitions move. This is a consensus problem (Chapter 9). Systems keep the map in a coordination service that routers watch, or have nodes share updates with each other by gossip. HBase, SolrCloud and pre-KRaft Kafka use ZooKeeper. LinkedIn's Espresso uses Helix, and MongoDB uses config servers. Kafka replaced ZooKeeper with its own Raft-based KRaft quorum. KRaft was production-ready in 3.3 in 2022. Kafka removed ZooKeeper mode in 4.0 in 2025. Node IP addresses change rarely, so DNS is fine for those.</p>
<p><strong>Caches will be stale</strong>, so the protocol must handle stale maps. The map carries a version, and the old owner rejects or redirects requests based on a stale version. Redis answers <code>MOVED</code> when ownership changed and the client should update its map. <code>ASK</code> is a one-off redirect during migration. MongoDB shards reject stale versions, and Kafka returns "not leader". The router refreshes its map and retries.</p>
<p><strong>The old owner must check ownership.</strong> Otherwise, a stale router sends a write to a leftover copy and gets OK. The new owner never sees the write. The acknowledged write then disappears when the old copy is deleted.</p>`,
      followups: [
        "What happens when a client's map is stale?",
        "Why is a coordination service needed?",
        "What stops the old owner from accepting writes after the move?",
      ],
      pitfalls: [
        "Assuming the map is always fresh",
        "Putting the coordination service in the request path",
        "Using DNS to track partition ownership",
      ],
    },
    {
      id: "q-routing-during-move",
      q: "Walk through what happens to reads and writes for a partition while it is moved to a new node. How do routers and clients find out?",
      diff: "hard",
      section: "request-routing",
      a: `<p><strong>The move</strong> usually has this shape, though details vary by system:</p>
<ol>
<li><strong>Copy</strong> a snapshot of the partition to the new owner. The old owner keeps serving all reads and writes meanwhile.</li>
<li><strong>Catch up</strong> by streaming changes made during the copy. Read them from the old owner's log or replication stream until the new owner is nearly current.</li>
<li><strong>Cut over</strong> by briefly pausing or fencing writes on the old owner. Apply the last changes. Then update the <strong>authoritative partition map</strong> with a new version, or epoch. Store it in ZooKeeper, etcd, MongoDB config servers or a Raft-based metadata store.</li>
<li><strong>Fence the old owner</strong>: from now on it must refuse writes for that partition. Otherwise, two owners accept writes, causing split brain.</li>
<li><strong>Clean up</strong>: the old owner deletes its copy only after a grace period.</li>
</ol>
<p><strong>How routers find out</strong>: they can subscribe to updates from the coordination service or learn about the move from a rejection. If a request carries the old map version, the old owner rejects or redirects it. Redis <code>MOVED</code> means a permanent move, so the router updates its map. Redis <code>ASK</code> means retry once at the target during migration without updating the map. MongoDB returns stale-version errors, and Kafka returns "not leader" errors. The router refreshes its map and retries.</p>
<p><strong>Why the checks matter</strong>: without step 4, a stale client writes to the leftover copy and gets an OK. The write vanishes when the copy is deleted. Epoch checks on every request turn a stale map from silent data loss into a cheap retry. Agreeing on who owns what at any moment is a consensus problem (Chapter 9). That is why the map lives in a linearizable store.</p>`,
      followups: [
        "What if the old owner keeps accepting writes after the map changed?",
        "What's the difference between Redis MOVED and ASK?",
        "Why not let each node decide ownership independently?",
      ],
      pitfalls: [
        "Deleting data on the old owner as soon as copying starts",
        "Assuming every client sees the new map instantly",
        "Forgetting writes that arrive during the copy",
      ],
    },
  ],
});
