// Chapter 12: The Future of Data Systems
// Authoring guide: docs/AUTHORING.md
DDIA.registerChapter({
  id: "ch12",
  part: 3,
  number: 12,
  title: "The Future of Data Systems",
  tagline: "Build systems from a log plus derived views, make correctness end to end, and own what your data does to people.",
  overview: `<p>The final chapter looks beyond individual tools. How do you combine them into applications that are reliable, correct, and easy to change? What responsibility comes with building those applications? Kleppmann is more opinionated here than in the rest of the book. He explains where he thinks data systems should go, drawing on logs and change data capture (<a href="#/ch11/learn/change-data-capture">Chapter 11</a>), batch processing (<a href="#/ch10/learn/why-batch">Chapter 10</a>), consensus (<a href="#/ch9/learn/consensus">Chapter 9</a>), and transactions (<a href="#/ch7/learn/why-transactions">Chapter 7</a>).</p>
<p>The problem is that <strong>no single system does everything</strong>. The same facts end up in a database, a search index, a cache, a warehouse, and an ML pipeline, and every copy must agree. Distributed transactions are the classic way to get that agreement. But they are slow and fragile, and most different kinds of stores don't support them. Its answer is to avoid synchronous coordination in most places while staying correct. <strong>Integrity</strong> means nothing is lost, duplicated, or invented, and it is non-negotiable. <strong>Timeliness</strong> means seeing the latest state right now. It is relaxed, and paid for only where an apology would cost too much.</p>
<p>The ideas build in order. First comes integration by deriving data. One ordered log is the source, and every other store is a deterministic view built from it. Where total order runs out, events carry explicit causal metadata. Retained events can be replayed through new code, so you no longer need the Lambda architecture's separate batch and stream codebases.</p>
<p>Across a whole organization, this is the database <strong>unbundled</strong>. The log does the work of a replication log, and stream processors maintain indexes. Application code becomes a derivation function. Derived data is where the write path meets the read path, all the way to the user's screen.</p>
<p>Correctness then follows the <strong>end-to-end argument</strong>. Clients create request IDs. Processing a log partition in sequence enforces constraints, and integrity holds without 2PC. Audits verify the system instead of trusting it. Finally, the same pipelines make decisions about people and record their behaviour. The book therefore closes with bias, feedback loops, accountability, privacy, and collecting less.</p>`,

  concepts: [
    // ---- data-integration ----
    {
      id: "data-integration",
      term: "Data integration",
      def: `An organization often keeps data in specialized systems: an OLTP database, search index, cache, warehouse, and ML feature store. Data integration makes those copies agree. Map the <strong>dataflow</strong> explicitly. For each kind of data, choose the <strong>system of record</strong>, the one place where every write is recorded first. Then decide which representations come from which sources, and in what order changes travel.`,
      problem: `No single storage technology serves every access pattern, because each one needs a different storage layout (Chapter 3). So organizations run several systems holding the same facts. The ad-hoc glue between them quietly lets the copies diverge: dual writes in request handlers, nightly exports, and hand-run backfills.`,
      why: `The more general a tool is, the more likely it is that one team's core requirement is another team's obscure feature. So the useful question shifts from "which database?" to "how does data flow between databases?". Once the dataflow is explicit, the rest of the chapter follows. There is one ordered log as the integration point, with deterministic consumers. Data is reprocessed when the logic changes, and end-to-end checks confirm that the copies still agree.`,
      ex: `Consider a bookshop. PostgreSQL holds orders and the catalog as the system of record. Debezium streams its committed changes into Kafka. Consumers update Elasticsearch for product search, Redis for hot product pages, and Snowflake or BigQuery for analytics. When the price of <em>Dune</em> changes, one committed row change reaches all four, in commit order.`,
      section: "data-integration",
    },
    {
      id: "derived-data",
      term: "Derived data (vs systems of record)",
      def: `Derived data comes from transforming other data. Examples include secondary and full-text indexes, caches, materialized views, denormalized copies, aggregates, warehouse tables, ML models, and feature tables. It is <strong>redundant</strong>: you can rebuild it from the authoritative <strong>system of record</strong>, where each fact is written once, usually normalized. The litmus test is, <em>could you rebuild it from something else?</em> If yes, it is derived.`,
      problem: `Each access pattern needs its own representation, so the same facts must exist in many stores. Without a clear rule about which copy is authoritative, nobody knows which one to trust when they disagree, or how to repair the others.`,
      why: `Calling data derived tells you how to operate it. You can throw it away and recompute it after a bug or schema change. Feed it from its source in order, using deterministic code. It will always lag its source a little. A view that is a few seconds behind has a <strong>timeliness</strong> issue, which heals as the pipeline catches up. A view that no longer matches its source has an <strong>integrity</strong> bug, and waiting will not fix it.`,
      ex: `Examples are an Elasticsearch index rebuilt from Postgres through CDC, a Redis cache of rendered product pages, a recommendation model retrained from click logs, and a warehouse table recomputed nightly. The orders table itself is not derived. But if orders are event-sourced (<a href="#/ch11/learn/event-sourcing">Chapter 11</a>), the table is a view of the order events.`,
      section: "data-integration",
    },
    {
      id: "source-of-truth-immutable-log",
      term: "Source of truth: one ordered, immutable log",
      def: `Record every write first in one append-only log, which gives it a position in a single total order, meaning one agreed sequence for all writes. Every other store is a <strong>derived view</strong> that applies the log in that order with deterministic code. The system of record can be the log itself (event sourcing), or an OLTP database whose change log, exposed through CDC, is the ordered stream. So the log need not be the first place the application writes. The single order holds <strong>within one log or partition only</strong>. Across partitions, services, or datacenters, there is no order for free (see limits of total ordering and capturing causal dependencies).`,
      problem: `With dual writes, systems can apply concurrent writes in different orders and diverge permanently. Client 1 sets the price to A, and client 2 sets it to B. The database ends with B, the index ends with A, and every write returned success (<a href="#/ch11/learn/change-data-capture">Chapter 11</a>).`,
      why: `A single source avoids dual-write divergence. With one order and deterministic consumers, log position decides each concurrency conflict once. Every view converges to a state consistent with some prefix of the log: views can lag, but they cannot diverge. A log also retains its contents, unlike a queue, which deletes what it delivers. Replaying it can rebuild any view. You can add new logic later as a consumer that starts from the beginning. This works only if derivations are deterministic. Put the timestamp or exchange rate into the event instead of having consumers read the clock or call a service.`,
      ex: `Debezium can read Postgres's write-ahead log into a Kafka topic keyed by product ID, using CDC. Alternatively, an event-sourced order service can append OrderPlaced events to Kafka and build its own tables from them. Chapter 11's <a href="#/viz/ch11/dual-writes">dual-writes viz</a> shows the divergence. Chapter 9's <a href="#/viz/ch9/total-order-broadcast">total-order-broadcast viz</a> shows convergence from one order.`,
      section: "data-integration",
    },
    {
      id: "derived-data-vs-distributed-transactions",
      term: "Derived data vs distributed transactions",
      def: `Distributed transactions and log-based derived data are two ways to keep several systems in sync. Distributed transactions order writes with locks and make them atomic with two-phase commit. This gives immediate consistency, such as read-your-writes, at the cost of coordination and fragility. Log-based derived data instead orders writes by their position in a log. Deterministic, idempotent replay makes them effectively atomic. This approach is usually asynchronous, so views can lag.`,
      problem: `Dual writes lead to permanent divergence between a database, a search index, a cache, and a warehouse. XA transactions across these different kinds of stores are slow, block when the coordinator fails, and are rarely supported.`,
      why: `Both approaches have the same goal but pay different prices. Distributed transactions buy timeliness: a reader immediately sees its own write everywhere. The price is coordination. An unresponsive participant stalls or aborts every transaction that touches it. A coordinator crash after the prepare phase leaves locks held in doubt. XA is also a lowest-common-denominator protocol (<a href="#/ch9/learn/distributed-transactions-in-practice">Chapter 9</a>).<br><br>Log-based derivation keeps faults local, so a slow consumer just lags. It works with anything that can consume a log. But it gives no read-your-writes across views unless you build it. For example, you could wait until the consumer has passed your write's offset. The book considers the log the more promising way to integrate different systems, and accepts the weaker timeliness.`,
      ex: `Compare XA across a MySQL database and an ActiveMQ queue with Postgres → Debezium → Kafka → Elasticsearch. With XA, a hung broker holds up database commits. With the log, a hung Elasticsearch cluster only makes search stale until it catches up from its committed offset.`,
      section: "data-integration",
    },
    {
      id: "limits-of-total-ordering",
      term: "Limits of total ordering",
      def: `A single totally ordered log needs every event to pass through one leader. That total order breaks down when throughput exceeds one machine and you partition the stream. It also breaks down across datacenters with their own leaders, microservices with separate state, and offline-capable clients. Deciding a total order is total order broadcast, which is equivalent to consensus (<a href="#/ch9/learn/total-order-broadcast">Chapter 9</a>).`,
      problem: `The log-as-source-of-truth idea assumes one order for everything. Real deployments are partitioned, geo-distributed, and service-oriented. Causally related events, such as an unfriend followed by a message, can then appear in the wrong order.`,
      why: `Most consensus algorithms assume one node can handle the whole stream's throughput. They offer no way to spread the work of deciding a single order across machines. At the time of the book, that was an open research problem. So in practice, order exists per partition, datacenter, or service. The application must cope with events whose relative order nobody decided.`,
      ex: `Kafka orders messages only within a partition, so a topic with 64 partitions has 64 independent orders. A multi-region deployment with a leader per region (for low latency and to survive a region outage) has no order between the regions' writes. Two microservices with their own topics have no order between them. A phone that accepts writes offline sees events in a different order from the server.`,
      section: "data-integration",
    },
    {
      id: "capturing-causal-dependencies",
      term: "Capturing causal dependencies across logs",
      def: `Causally related events may travel through different logs, such as partitions, services, or datacenters. Make that dependency explicit. The later event records the ID or version of the state it was based on, such as the friend-list version the user saw. Consumers hold that event until they have applied the state it depends on. Logical clocks can order events too, but only if consumers wait for every input to pass a timestamp.`,
      problem: `A consumer joining two streams can act on an effect before seeing its cause. For example, it pushes a post about Ben to Ben because the unfriend event is still in flight in another partition. Side effects like notifications can't be undone.`,
      why: `Correctness usually needs causality rather than a total order: the consumer must see a cause before acting on its effect. Wall-clock timestamps don't capture causality. Clocks skew (Chapter 8), and a timestamp says nothing about an event still in flight. Lamport timestamps (<a href="#/ch9/learn/lamport-timestamps">Chapter 9</a>) give an order, but the consumer must still wait for its slowest input. Conflict resolution such as CRDTs (Chapter 5) converges state but cannot recall a notification already sent. Recording what the user saw costs waiting only when the cause really is late.`,
      ex: `In the book's unfriend example, Ana removes Ben as a friend, then posts a complaint about him to her remaining friends. If friendships and posts flow through different partitions, the notifier can join the post with a stale friend list and notify Ben. One fix is to partition both streams by author ID. Another is for the post to carry the friend-list version Ana saw. The notifier then holds the post until its own copy reaches that version (the unfriend-race viz).`,
      section: "data-integration",
    },

    // ---- reprocessing ----
    {
      id: "reprocessing-for-evolution",
      term: "Reprocessing for application evolution",
      def: `Reprocessing derives a new view from the full history of retained events. Build it side by side with the old view. Then roll out a schema or logic change gradually, shifting a fraction of reads at a time. You can roll back at any point, like laying a third rail during a railway gauge conversion.`,
      problem: `In-place schema migrations of large datasets are risky and often irreversible, and stream processing alone can only fix future data, not history.`,
      why: `Stream processing keeps views current as their inputs change. Reprocessing the whole history lets you restructure a view completely. That goes beyond simple changes like adding an optional field (Chapter 4). Running old and new views side by side makes every step reversible: move some readers, compare, and retreat if the new view is wrong. Large, frightening migrations become routine.`,
      ex: `The book uses a railway analogy. The Great Western Railway's 7 ft &frac14; in broad gauge was converted to standard gauge over decades. Mixed-gauge, three-rail track let both kinds of train run during the transition. The last broad-gauge lines were converted in May 1892. For a search index, build v2 from the retained log into a new index. Send 5% of queries to it and compare relevance. Then switch an Elasticsearch index alias, which changes atomically.`,
      section: "reprocessing",
    },
    {
      id: "lambda-architecture",
      term: "Lambda architecture",
      def: `Nathan Marz proposed the Lambda architecture in his 2011 blog post "How to beat the CAP theorem". He later covered it in <em>Big Data</em>, published by Manning in 2015 with James Warren. Incoming data is appended as immutable events to an ever-growing <strong>master dataset</strong>. A <strong>batch layer</strong>, originally Hadoop MapReduce, periodically recomputes read-optimized batch views from all of it. A <strong>speed layer</strong>, originally Storm, processes events since the last batch run. It covers recent data with low latency. A <strong>serving layer</strong> makes the batch views queryable. Queries merge them with the speed layer's real-time views.`,
      problem: `In 2011, stream processors were fast but young and less reliable. Batch processing was dependable but slow. Marz wanted both correct history and low latency.`,
      why: `Lambda got something important right: immutable raw events plus recomputable views. You can fix a bug in derivation code by recomputing. The book has three critiques. First, you must write the same logic in a batch framework and a stream framework, and keep the two identical. Abstractions like Twitter's Summingbird help, but you still debug, tune, and operate two systems. Second, the two outputs must be merged at read time. That is easy for simple aggregates over tumbling windows. It is hard for joins, sessionization, or outputs that aren't time series.<br><br>Third, recomputing everything is expensive. Batch layers therefore drift toward incremental batches, an hour at a time. This brings back stragglers and window-boundary problems, and the batch layer stops being simple. The speed layer may use approximate algorithms, but that is optional, not what defines it.`,
      ex: `Marz built Storm at BackType, and Twitter open-sourced it in 2011. Lambda paired Storm with Hadoop. Twitter open-sourced Summingbird in 2013 as a direct response to "write it twice". It let one Scala definition run on both Scalding (Hadoop) and Storm.`,
      section: "reprocessing",
    },
    {
      id: "unifying-batch-and-stream",
      term: "Unifying batch and stream processing",
      def: `Run the same code over historical and live data in one engine. This requires replaying historical events through the stream engine. It also needs exactly-once, or effectively-once, semantics and windowing by event time rather than processing time. Apache Beam, Flink, and Spark Structured Streaming follow this model.`,
      problem: `The Lambda architecture duplicated every piece of logic in a batch framework and a stream framework. It also had to merge their outputs at read time.`,
      why: `Each requirement removes one reason for Lambda's second codebase. Replay lets the stream engine see history. Effectively-once processing (<a href="#/ch11/learn/fault-tolerance">Chapter 11</a>) makes its output as trustworthy as a batch rerun. Event-time windows (<a href="#/ch11/learn/reasoning-about-time">Chapter 11</a>) put a replayed year of events into last year's windows instead of today's. Determinism matters too: don't read wall clocks or call mutable services inside the derivation.`,
      ex: `The Dataflow Model paper by Akidau et al. (VLDB 2015) underlies Google Cloud Dataflow and Apache Beam. Apache Beam has been a top-level Apache project since January 2017. Its pipelines run on Flink, Spark, and Dataflow. Spark Structured Streaming arrived experimentally in Spark 2.0 in 2016 and was declared production-ready in 2.2 in 2017. Flink 1.12 (2020) added a batch execution mode for DataStream programs.`,
      section: "reprocessing",
    },
    {
      id: "kappa-architecture",
      term: "Kappa architecture",
      def: `Jay Kreps named the Kappa architecture in "Questioning the Lambda Architecture" (O'Reilly Radar, July 2014). It keeps only the stream path, with no separate batch layer. To reprocess, start a second instance of the job from the beginning of the retained log. Write to a <strong>new</strong> output table. When the new job has caught up, switch readers to the new table, then stop the old job and delete the old table.`,
      problem: `Lambda required writing and operating every computation twice, and the two versions drifted apart.`,
      why: `Kappa has several preconditions. The log must keep full history through long retention, tiered storage, or an archive replayed through the same code. A compacted topic is enough only for views that need the latest value per key. The job must use event-time windows and deterministic code. Its sinks must be idempotent or versioned. Turn off side effects such as emails and payments during replay. You also need capacity to replay well above real-time speed. DDIA argues for unifying batch and stream processing in one system. That is the idea behind Kappa. Batch engines did not disappear. The lasting lesson is to have one definition of each derivation.`,
      ex: `Kreps described this approach with Kafka and Samza at LinkedIn. To fix a metric today, deploy v2 of a Flink or Kafka Streams job as a new consumer group. Read from the earliest offset and write into <code>metrics_v2</code>. Diff the result against <code>metrics_v1</code>, then repoint the dashboards. Kafka tiered storage (KIP-405; early access in 3.6, production-ready in 3.9) makes long retention cheaper by moving old segments to object storage.`,
      section: "reprocessing",
    },

    // ---- unbundling-databases ----
    {
      id: "unbundling-the-database",
      term: "Unbundling the database",
      def: `Think of dataflow across an organization as one big database, pulled apart and rebuilt from separate pieces. A durable log does the replication log's job. Stream processors handle triggers, index maintenance, and materialized-view refresh. Specialized stores, such as a search index, cache, column store, and graph database, become the indexes and views. A database already works this way inside. <code>CREATE INDEX</code> takes a consistent snapshot, builds the index, applies writes made in the meantime, then maintains it on every commit. Unbundling does the same across systems. <strong>Federated</strong> systems unify <em>reads</em> through one query interface over many stores. <strong>Unbundled</strong> systems unify <em>writes</em>, propagating every change to every store through a log.`,
      problem: `Inside one database, indexes and views stay in sync automatically. Once data spans many specialized systems, teams rebuild that machinery by hand with dual writes and ETL.`,
      why: `Unbundling aims for Unix-style composability, meaning small tools with a uniform interface, together with database-style guarantees. The book says an asynchronous log with idempotent consumers is far more robust than distributed transactions across heterogeneous stores. A failed consumer falls behind and catches up instead of failing everyone. That is loose coupling between systems. Different teams can own the producer and each consumer, which is loose coupling between people. The costs are many moving parts to operate and no read-your-writes across views by default. Schemas on the log become public contracts, and debugging spans systems. If one database does everything you need, use it. Unbundle only when no single product fits.`,
      ex: `One example is Postgres → Debezium → Kafka → Elasticsearch + Redis + warehouse. Kleppmann presented the idea as "Turning the database inside-out" at Strange Loop 2014 and on the Confluent blog in 2015. He said the missing piece was a declarative "CREATE INDEX across systems". Streaming databases such as Materialize, built on Differential Dataflow, and ksqlDB move toward that goal.`,
      section: "unbundling-databases",
    },
    {
      id: "federated-databases",
      term: "Federated databases (unifying reads)",
      def: `A federated database, or polystore, gives you one query interface over many storage engines. Examples are PostgreSQL foreign data wrappers and Trino connectors. Unbundled databases instead unify writes by propagating changes through a log.`,
      problem: `Data spread across specialized stores is hard to query together. Federation solves reading across them, but does nothing to keep their writes consistent.`,
      why: `Federation helps with exploration and ad-hoc joins across systems. It leaves the harder problem untouched: keeping writes consistent between the stores. Queries also inherit the speed and limits of the slowest or least capable source. Each connector differs in how much work it can push down to its source.`,
      ex: `PostgreSQL's <code>postgres_fdw</code> is an SQL/MED foreign data wrapper. It queries a remote Postgres as if its tables were local. Trino, formerly PrestoSQL, comes from the creators of Facebook's Presto. Its connectors join Hive, MySQL, Kafka, and Elasticsearch data in one SQL query.`,
      section: "unbundling-databases",
    },
    {
      id: "application-code-as-derivation",
      term: "Application code as a derivation function",
      def: `Think of application logic as functions that derive one dataset from another. Examples include full-text tokenization, feature extraction, and cache rendering. Stream processors subscribe to changes and run these functions, much as a spreadsheet recomputes dependent cells.`,
      problem: `Databases run custom code poorly and rarely let apps subscribe to changes, so apps poll and hand-maintain derived data.`,
      why: `Some derivation functions are generic. A secondary index just picks a field, so databases ship that function. Most derivations are application-specific, such as language-aware tokenizers, feature extraction, and page rendering. They need custom code, which databases host poorly. Deployment, versioning, dependencies, and scaling all fight the database. Running that code in stream processors next to the log gives you the spreadsheet property: change an input and every dependent result updates. The difference is that this happens durably, with fault tolerance, across many machines. It needs ordered input and effectively-once processing, because losing even one message leaves a derived dataset permanently wrong.`,
      ex: `VisiCalc (1979) recomputed dependent cells automatically. In a data system, a Kafka Streams app can keep a state store of rendered product pages, backed by a changelog topic. Other examples are a ksqlDB materialized table and a Flink job computing fraud features from payments. A scheduled job that retrains a model from click logs also fits.`,
      section: "unbundling-databases",
    },
    {
      id: "dataflow-vs-rpc",
      term: "Subscribing to streams instead of RPC",
      def: `Don't synchronously call another service for data, such as the current exchange rate, on every request. Instead, subscribe to its stream of changes and keep a local copy. Each request then becomes a local lookup, or stream-table join.`,
      problem: `Synchronous service-to-service calls add latency to every request and make one service's outage another's outage.`,
      why: `The local lookup is faster and survives the upstream's outage. Upstream load also scales with how often its data changes, not how often you read it. Paraphrasing the book: the fastest and most reliable network request is the one you don't make. There are costs. The copy lags, so record which version you used. A new instance must bootstrap from a snapshot plus stream, and the stream's schema becomes a public contract. Time matters for the join too. Reprocessing old purchases must use the rate in force at purchase time, not today's. That requires a time-dependent <a href="#/ch11/learn/stream-joins">stream-table join</a>.`,
      ex: `In the book's exchange-rate example, a checkout service subscribes to rate updates. It keeps the current rate per currency pair in a local table instead of calling the rates service on every purchase. Kafka Streams supports the same pattern. Build a GlobalKTable from a compacted topic of catalog prices, then join it with the order stream.`,
      section: "unbundling-databases",
    },

    // ---- write-path-read-path ----
    {
      id: "write-path-read-path",
      term: "Write path and read path",
      def: `The write path is eager work done whenever data is written: updating indexes, caches, and materialized views. The read path is lazy work done when someone queries. Derived data is where the two meet. Indexes, caches, and materialized views move that boundary.`,
      problem: `Teams tune caches and indexes ad hoc without seeing the trade-off: each one moves work between writes and reads. Precomputed data is also only as fresh as its update pipeline.`,
      why: `There is a spectrum. With no index, writes are trivial and every query scans everything, like grep. With an index, each write does some work and each read does a few lookups. A cache of popular results precomputes common queries. At the extreme, you precompute the answer to every possible query. Reads become a single lookup, but the query space is effectively infinite, so writes become impossible. Like eager versus lazy evaluation, the right point depends on the read/write ratio and query distribution. Anything precomputed is only as fresh as the pipeline that maintains it.`,
      ex: `In search, indexing tokenizes a document and updates the inverted index on the write path. A query looks up each term, intersects the postings, and ranks the results on the read path. Elasticsearch's refresh, about once a second by default, is the tunable point where the two meet. Twitter's home timeline (<a href="#/ch1/learn/describing-load">Chapter 1</a>) is the same choice. It uses fan-out on write for most accounts and merge on read for accounts with huge follower counts.`,
      section: "write-path-read-path",
    },
    {
      id: "pushing-state-to-clients",
      term: "Pushing state changes to clients",
      def: `Extend the write path to the user's device. Servers push changes over WebSockets or server-sent events, while clients keep local state, often with offline support. When a client reconnects, it catches up from the last offset it saw, meaning its position in the stream of changes.`,
      problem: `Request/response gives users a snapshot that silently goes stale until they reload.`,
      why: `The state on a device is a cache of server state. The pixels on screen are a materialized view of the client's model. Pushing changes keeps both fresh without polling. Resuming from an offset turns "reload the page" into ordinary log consumption. The barrier is that request/response is built into databases, client libraries, frameworks, and protocols. Few datastores offer subscriptions to changes as a first-class operation.`,
      ex: `Server-sent events (EventSource) and WebSockets carry updates to open pages. Client frameworks such as Elm and React with Redux already manage UI state as a stream of events. Cloud Firestore snapshot listeners push changes to query results. Its offline cache is on by default on Android and Apple platforms, and opt-in on the web. Kleppmann's "Local-first software" essay (Ink &amp; Switch, 2019, with co-authors) takes the idea further with CRDT-based sync.`,
      section: "write-path-read-path",
    },
    {
      id: "reads-as-events",
      term: "Reads as events",
      def: `Send read requests through the same stream processor as writes. A read becomes a stream-table join that you can log. This is useful for recording what state a user saw before acting, which captures causal dependencies. It also helps with queries spanning many partitions.`,
      problem: `When reads are invisible transient requests, you can't reconstruct what a user knew when they made a decision. Multi-partition queries also need ad-hoc fan-out code.`,
      why: `A read routed through the stream processor joins a stream of queries with stored state, so it can be recorded like any other event. That captures exactly what each user saw before acting, the basis for tracking causal dependencies. The processor's partitioning and message routing can also answer queries that need data from many partitions. The cost is storage and I/O for every read, so it is a trade-off. If one partition can serve a read, routing it through a processor buys nothing.`,
      ex: `Storm's distributed RPC computed a URL's reach on Twitter across partitions. Reach is the number of distinct people who saw the URL: the union of followers of everyone who tweeted it. Fraud scoring uses a similar join. One purchase is joined with the reputations of its IP address, email address, billing address, and shipping address, each stored in its own partition.`,
      section: "write-path-read-path",
    },

    // ---- end-to-end-argument ----
    {
      id: "duplicate-suppression",
      term: "Duplicate suppression (and its scope)",
      def: `Duplicate suppression detects and discards repeated deliveries of the same operation. Each mechanism has a limited scope. TCP deduplicates within one connection, and a transaction is atomic per attempt. Kafka exactly-once covers Kafka-to-Kafka processing. Only an ID generated at the origin and checked at the final effect deduplicates end to end.`,
      problem: `Faults make retries unavoidable. Each layer's deduplication stops at its own boundary, so retries from outside it still duplicate effects. Examples are a reconnecting client or a user double-click.`,
      why: `Lower-layer deduplication still helps because fewer duplicates reach your application. But each mechanism covers only its own scope. TCP discards retransmitted copies of the same bytes within one connection. A resubmitted HTTP request is new data to TCP, even on the same keep-alive connection. So list every retry path: client timeouts, user double-clicks, consumer restarts, and producer retries. Check that some mechanism's scope covers each one. Usually only an end-to-end ID does.`,
      ex: `SQS FIFO queues drop a repeated MessageDeduplicationId within a 5-minute interval. Kafka's idempotent producer drops duplicate batches within one producer session. Kafka transactions (0.11, KIP-98) make read-process-write within Kafka atomic. None of them stops a user who double-clicks "Pay" or a client that retries after a timeout.`,
      section: "end-to-end-argument",
    },
    {
      id: "idempotence-via-operation-ids",
      term: "Idempotence via operation IDs",
      def: `The client, where the operation originates, generates a unique ID such as a UUID <strong>once per logical operation</strong>. It sends that ID with every retry. Where the effect is applied, one transaction first inserts the ID into a table with a <strong>UNIQUE</strong> constraint, then performs the effect. A retry violates the constraint and aborts instead of applying the effect twice. Store the original response with the ID so a retry gets the same answer.`,
      problem: `Retries after timeouts are unavoidable. Non-idempotent operations, such as a $11 debit, can otherwise apply twice.`,
      why: `This is the foundational pattern for reliable systems on top of at-least-once delivery. The check and effect must commit together. A concurrent second INSERT of the same key waits for the first transaction to commit or abort. It then fails or proceeds, so two duplicates can't both succeed. Check-then-insert in separate steps would let both pass.<br><br>Generate the ID per user intent, for example when the payment form is rendered, not in the server's retry loop. A hash of the relevant form fields also works as an ID. But it merges two genuinely separate identical operations, such as paying Bob $11 twice on purpose. Pass the ID to downstream side effects so they can deduplicate too. The requests table doubles as an event log.`,
      ex: `Stripe uses an <code>Idempotency-Key</code> header. It saves the first request's status code and body with the key, and returns them for retries. Keys may be removed once they are at least 24 hours old. EC2's RunInstances takes a <code>ClientToken</code> so a retried launch does not start a second set of instances.`,
      section: "end-to-end-argument",
    },
    {
      id: "end-to-end-argument",
      term: "End-to-end argument",
      def: `Some functions, such as duplicate suppression, integrity checking, and encryption, require knowledge that only the applications at the two ends have. The communication system cannot provide those functions correctly on its own. Lower layers can offer partial versions, worthwhile only as performance optimizations. This is the end-to-end argument from Saltzer, Reed &amp; Clark (ACM Transactions on Computer Systems, 1984). An earlier version appeared in 1981.`,
      problem: `Each layer's guarantee stops at its boundary, whether TCP dedup, transactions, or broker exactly-once. Failures and retries from outside that boundary still corrupt data.`,
      why: `For data systems, strong database guarantees are not enough by themselves. Even serializable transactions cannot make an application free of data loss or corruption. The application also needs end-to-end measures such as request IDs and integrity checks. Lower-layer features still matter because they make higher-level failures rarer, but they cannot ensure correctness alone. The book wishes for abstractions that package these end-to-end mechanisms, so every application need not reimplement them.`,
      ex: `The paper uses careful file transfer as an example. Network checksums don't catch a corrupted disk at the sender or a bug in the copy program. So the endpoints must compare a checksum of the whole file. Likewise, Ethernet and TCP checksums miss software bugs at either end. WiFi encryption protects one radio hop, and TLS protects the network path. Only end-to-end encryption protects against a compromised server. Kafka's exactly-once also does not make an email-sending consumer idempotent.`,
      section: "end-to-end-argument",
    },

    // ---- enforcing-constraints ----
    {
      id: "uniqueness-requires-consensus",
      term: "Uniqueness constraints require consensus",
      def: `A uniqueness constraint rejects a second concurrent claim to the same value. That needs a single decision point per value, such as a leader or log partition, which is consensus. Asynchronous multi-leader replication cannot enforce it. You can scale enforcement by partitioning on the constrained value.`,
      problem: `In a distributed, replicated system two nodes can each accept the same username or seat if they decide independently.`,
      why: `Rejecting a violating write immediately requires synchronous coordination. A single authority must decide which claim came first. Partition by the constrained value, such as a username hash or seat ID, to scale this. Only claims on the same value then need the same decision point. With automatic leader failover, choosing that leader is itself consensus (<a href="#/ch9/learn/consensus">Chapter 9</a>). CRDTs cannot help: they merge concurrent writes but cannot reject one.`,
      ex: `Two regions using asynchronous multi-leader replication both accept "alice" within 50 ms. They discover the conflict only when replication catches up. One alternative routes every claim for a username to one log partition processed by a single thread. Another uses a linearizable conditional write in a consensus-backed store. <a href="#/ch9/interview/q-unique-usernames">Chapter 9's username question</a> compares options such as Spanner and Cassandra's lightweight transactions.`,
      section: "enforcing-constraints",
    },
    {
      id: "enforcing-constraints-on-streams",
      term: "Enforcing constraints on streams",
      def: `Route every request that could conflict to the same log partition, partitioned by username, seat, or account. The log gives that partition a total order. This is total order broadcast, which is equivalent to consensus. A single-threaded processor consumes the partition in order and checks its local state: is this name taken? It emits an accept or reject event tagged with the request ID. The client <strong>waits for that event</strong> before telling the user. For operations spanning several partitions, split the work into instructions tagged with the request ID. Each partition applies them idempotently (see multi-partition request processing).`,
      problem: `Distributed systems can't use a single database's UNIQUE constraint or transaction. Using 2PC across partitions is slow and fragile.`,
      why: `Many constraints don't need distributed transactions if you can partition the work. This is actual serial execution (<a href="#/ch7/learn/serial-execution">Chapter 7</a>) applied to a log and scaled out by partitioning. Some details matter. Normalize the value before hashing, so "Alice" and "alice" match. Checkpoint processor state atomically with its input offset, so a restart neither forgets nor re-decides a claim. Partitions alone provide order, not transactions. The constraint holds only because one consumer applies a deterministic check in that order, and the client waits for its decision.`,
      ex: `For username registration, key claims by the lowercased username and send them to a <code>username-claims</code> topic. A Kafka Streams or Flink job keeps taken names in a state store. It writes "accepted" or "rejected" to an outcome topic. The same shape works for seats per event, stock per SKU, or wallet balance per user. LMAX ran its exchange's business logic on one thread over an event-sourced in-memory model. Martin Fowler's 2011 article reported about 6 million orders per second.`,
      section: "enforcing-constraints",
    },
    {
      id: "multi-partition-request-processing",
      term: "Multi-partition request processing",
      def: `Some operations, such as a transfer, touch several partitions. Append the operation once to a log. Deterministically split it into per-partition instructions tagged with the request ID. Each partition applies its instructions idempotently, with no atomic commit across partitions.`,
      problem: `Two-phase commit across partitions reintroduces coordinator blocking, locking and coupling.`,
      why: `The single append to the request log is the commit point. Everything after it is derived deterministically and deduplicated by request ID. Partitions never coordinate synchronously, and crash recovery is just replay. The trade-off is that a reader can briefly see the debit without the credit. The money is late rather than lost. 2PC hides that intermediate state behind locks at the cost of coordination. Here it is visible briefly but can never become permanent. To prevent overdrafts, validate in a processor partitioned by the payer's account before the request enters the log.`,
      ex: `Transfer r-91 moves $50 from account A to account B. Step 1: append r-91 to the request log. Step 2: a splitter emits "debit A $50 (r-91)" to A's partition and "credit B $50 (r-91)" to B's. Step 3: each account processor applies instructions in order and drops repeats. It records applied request IDs atomically with the balance. If the splitter crashes after emitting the debit, it restarts from its checkpoint and re-emits both instructions. A's processor ignores the second debit. The Calvin database (SIGMOD 2012) uses a related idea: agree on a log of transactions, then execute it deterministically on each partition.`,
      section: "enforcing-constraints",
    },

    // ---- timeliness-and-integrity ----
    {
      id: "timeliness-vs-integrity",
      term: "Timeliness vs integrity",
      def: `The word "consistency" lumps together two different properties. <strong>Timeliness</strong> means users see the system in an up-to-date state. A violation, such as a stale read, heals if you wait and try again. <strong>Integrity</strong> means there is no corruption: nothing is lost, duplicated, contradictory, or invented. Every derived dataset must accurately reflect its source. An integrity violation is permanent until someone detects and repairs it. Paraphrasing the book: a timeliness violation is eventual consistency, while an integrity violation is perpetual inconsistency.`,
      problem: `Calling every anomaly an "inconsistency" leads teams to over-coordinate or to dismiss corruption as eventual consistency.`,
      why: `These are not two settings of one knob. ACID transactions bundle them as linearizable reads plus atomic commit, so the difference rarely mattered. Asynchronous dataflow separates them. It gives up guaranteed timeliness while keeping integrity central through effectively-once processing. In most applications, integrity matters far more: stale is annoying, but corrupt can be catastrophic. Protect integrity everywhere. Buy timeliness only where the user really needs the latest state now, through synchronous coordination or by waiting for a consumer to acknowledge a write.`,
      ex: `A purchase from the last 24 hours missing from your card statement is a normal timeliness issue. A statement balance that doesn't equal the sum of its transactions is an integrity failure. So is a charge that vanishes. In a stream-based transfer, seeing account A debited before B is credited is timeliness lag. A debit applied twice after replay is an integrity violation.`,
      section: "timeliness-and-integrity",
    },
    {
      id: "loosely-interpreted-constraints",
      term: "Loosely interpreted constraints (apologies)",
      def: `Sometimes you can let a constraint break temporarily, then fix it with a compensating action. You might apologize, issue a refund, or re-book. This works when the apology is affordable. Examples include overbooked flights, back-ordered items, overdrafts, and duplicate usernames.`,
      problem: `Enforcing every constraint synchronously before acknowledging a write requires coordination. That costs latency and availability, even where the business already handles violations.`,
      why: `Ask two questions about each invariant: what does a user see if it briefly breaks, and what does the apology cost? If both are acceptable, write optimistically and check afterwards. Many businesses need the apology process anyway. Warehouse stock gets damaged, and passengers miss connections, so a synchronous check buys little. Pat Helland describes business as running on memories, guesses, and apologies. A saga (<a href="#/ch9/learn/distributed-transactions-in-practice">Chapter 9</a>) applies this pattern across services: local transactions plus compensating actions, without isolation.`,
      ex: `Airlines overbook on purpose and compensate passengers denied boarding; US DOT rules set minimum compensation. Retailers back-order or refund oversold items. Banks allow overdrafts and charge a fee. Amazon's Dynamo shopping cart always accepts "add to cart" and merges divergent versions. The 2007 paper notes that a deleted item can reappear after a merge. That consequence was accepted in exchange for never rejecting a customer's write.`,
      section: "timeliness-and-integrity",
    },
    {
      id: "coordination-avoidance",
      term: "Coordination-avoiding data systems",
      def: `Coordination-avoiding systems preserve integrity on derived data without atomic commit, linearizability, or synchronous cross-partition coordination. They use loose constraints where acceptable. This lets them run multi-leader across datacenters with good performance and availability.`,
      problem: `Synchronous coordination everywhere limits throughput, latency and availability, especially across regions.`,
      why: `Coordination is a cost to minimize, not abolish. Synchronous coordination means fewer apologies, but costs latency and availability. Look for the sweet spot. Serializable transactions remain useful at small scope, such as inside one partition or one service's database. Heterogeneous XA transactions are not needed. Bailis et al.'s <strong>invariant confluence</strong> gives a test. If any two valid states diverging from a common valid state always merge into a valid state, that invariant needs no coordination.`,
      ex: `"Coordination Avoidance in Database Systems" (Bailis et al., PVLDB vol. 8, 2014; presented at VLDB 2015) gives examples. Foreign keys under inserts are invariant-confluent. So is a lower bound on a counter that only increases. Gap-free sequential IDs are not. Neither is a balance kept non-negative under concurrent withdrawals. A multi-region system can accept writes in every region and replicate asynchronously. It coordinates only for those few invariants.`,
      section: "timeliness-and-integrity",
    },

    // ---- trust-but-verify ----
    {
      id: "trust-but-verify",
      term: "Trust, but verify (auditability)",
      def: `Treat your system model as usually true, not always true. That model says fsync'd data survives, memory holds what was written, the CPU computes correctly, the database enforces constraints, and your code is right. Check those assumptions continually and end to end. Read data back. Reconcile derived data against its source using counts, sums, and invariants. Scrub replicas, and restore backups regularly.`,
      problem: `Hardware, databases, and application code all occasionally violate their assumed guarantees. Silent corruption can then spread to replicas, views, and backups.`,
      why: `Rare events happen daily at scale. Without checks, corruption stays silent until months later. Large storage systems such as HDFS and Amazon S3 already distrust disks: they continually read data back, compare replicas, and re-replicate. Immutable events and deterministic derivations make such auditing possible, and Merkle trees add tamper evidence. End-to-end integrity checks work like automated tests: they reduce fear of change and let you move faster. The book warns that weaker-guarantee systems are spreading without an auditing culture. As a result, more problems will go unnoticed.`,
      ex: `In January 2017, a GitLab engineer accidentally deleted the primary database's data directory. None of its five backup and replication mechanisms worked as assumed. GitLab restored from an LVM snapshot about six hours old. Jepsen's 2020 analysis found that PostgreSQL 12.3's SERIALIZABLE level allowed G2-item anomalies, fixed in 12.4. Accountants have reconciled ledgers for centuries for the same reason.`,
      section: "trust-but-verify",
    },
    {
      id: "designing-for-auditability",
      term: "Designing for auditability",
      def: `Design for auditability by structuring the system so its correctness can be checked. Keep input events immutable and derivations deterministic, so they can be rerun. Add redundant derivations for comparison. Periodically reconcile derived data against its source, end to end.`,
      problem: `When transactions mutate state in place, it's hard to tell afterwards what happened and why. Silent corruption can go undetected.`,
      why: `Event-based systems provide provenance: they record where each value came from. User input is immutable, and every state update is derived deterministically. That means you can rerun a derivation and get the same result, and explain why a value is what it is. You can also run a second, independent derivation in parallel and compare the two. Explicit dataflow makes debugging easier too. Trace a wrong number back to the events and code version that produced it.`,
      ex: `Derive a ledger's balances from immutable transfer events. Then auditors can check that debits equal credits and recompute any account from its events. They can also recompute one day's revenue table with independent code and diff it. Contrast an <code>UPDATE</code> that overwrites a balance in place and leaves no record of why it changed.`,
      section: "trust-but-verify",
    },
    {
      id: "cryptographic-auditing",
      term: "Cryptographic auditing (Merkle trees, transparency logs)",
      def: `Cryptographic auditing uses hash chains and Merkle trees. Any change to recorded history changes a root hash. This efficiently proves both that a record is included and that a log has only been appended to. Certificate Transparency and Git use these techniques. Blockchains use them too, at much higher cost.`,
      problem: `Without tamper evidence you must trust whoever operates a log not to rewrite history.`,
      why: `Publishing or gossiping root hashes lets outsiders detect rewriting. Inclusion and consistency proofs grow logarithmically with log size, so auditors don't need a full copy. The book is cautious about blockchains. They add Byzantine-fault-tolerant consensus (Chapter 8) at a high throughput cost, and proof-of-work wastes a lot of energy. It expects Merkle trees and similar integrity checks to spread into ordinary data systems.`,
      ex: `Certificate Transparency (RFC 6962, 2013) records publicly trusted TLS certificates in append-only Merkle-tree logs. Anyone can audit them. Chrome requires proof of logging for publicly trusted certificates issued after April 2018. Enforcement began in Chrome 68 in July 2018. Git's object model is a Merkle DAG: a commit's hash covers the whole history before it.`,
      section: "trust-but-verify",
    },

    // ---- predictive-analytics ----
    {
      id: "predictive-analytics",
      term: "Predictive analytics about people",
      def: `Predictive analytics uses data to predict an individual's outcome. Will they reoffend, repay a loan, make costly insurance claims, or do well in a job? The system then acts on that prediction automatically. Unlike a weather forecast, these predictions directly shape people's lives. The models also extrapolate from the past, including its discrimination.`,
      problem: `Organizations wanted cheaper, more consistent decisions about people, and assumed data-driven means objective.`,
      why: `Organizations err on the side of caution, because a wrong "yes" is visible and a wrong "no" is not. So people are wrongly excluded. When different companies reuse the same data and models, one flag can shut someone out of jobs, air travel, insurance, rented housing, and financial services at once, with little recourse. The book calls this an "algorithmic prison". Removing protected attributes is not enough. Features like postal code or IP address act as proxies for race. "Redlining by algorithm" is a fair analogy, and proxies are the mechanism. A future better than the past takes moral imagination, which only people can supply.`,
      ex: `ProPublica's 2016 analysis examined the COMPAS recidivism score. Among Black defendants who did not reoffend, about 45% were labelled higher risk, against about 23% of white defendants. The vendor, Northpointe, disputed the analysis. It argued that the score was equally well calibrated for both groups. Obermeyer et al. (<em>Science</em>, 2019) studied a widely used US healthcare algorithm. It used past spending as a proxy for medical need and underestimated the needs of Black patients.`,
      section: "predictive-analytics",
    },
    {
      id: "algorithmic-accountability",
      term: "Algorithmic accountability",
      def: `Algorithmic accountability means people can get an explanation, contest an automated decision, and correct it. Someone must be responsible when the decision is wrong. This requires transparency about data and models, plus a path to appeal.`,
      problem: `Automated decisions can systematically exclude people in an 'algorithmic prison', with no one accountable and no recourse.`,
      why: `A human decision can be questioned and appealed. With an algorithm, responsibility is unclear: is it the scoring agency, data broker, model vendor, or engineer? A traditional credit score asks how you behaved in the past. In many countries, the law lets you see and correct the report behind it. A model built on many signals instead asks how people like you behaved, which amounts to stereotyping. Statistics can be right on average and wrong about an individual. Accountability means explanations and data people can inspect and correct. It also needs a human appeal path and monitoring for mistakes.`,
      ex: `US lenders must give specific reasons for an adverse action under ECOA and Regulation B. GDPR Article 22 has applied since May 2018. It restricts significant decisions based solely on automated processing and requires safeguards such as human intervention. The EU AI Act has been in force since August 2024 and classes credit scoring and hiring systems as high-risk. In the Dutch childcare-benefits scandal, thousands of families were wrongly accused of fraud. A risk model that used nationality as a factor contributed. The government resigned over it in January 2021.`,
      section: "predictive-analytics",
    },
    {
      id: "feedback-loops-in-data-driven-decisions",
      term: "Feedback loops in data-driven decisions",
      def: `Automated decisions change the data a model later learns from, so the model can fulfil its own predictions. The book gives an example. A person in good standing suffers a misfortune beyond their control and misses payments. Their credit score drops, and employers who check credit scores turn them down. Unemployment pushes them toward poverty, and their score drops further. A related effect is <strong>selective labels</strong>: a denied applicant never gets to repay, so the data can never show the denial was wrong. Recommendation <strong>echo chambers</strong> are another related effect.`,
      problem: `Models are retrained on data produced by their own decisions.`,
      why: `Systems can reinforce their own biases. That calls for deliberate audits, counterfactual reasoning, and humility about model outputs. Systems thinking helps: analyze the whole loop, including the people reacting to it. Does the loop amplify existing differences or counteract them? Engineering responses include a small randomized exploration or holdout slice to observe counterfactual outcomes. Also log scores for offline evaluation and monitor outcomes by group. The outcome test compares repayment among approved members of different groups. If one group repays more often, it may have faced a stricter bar. But that is a warning sign, not proof, because of infra-marginality.`,
      ex: `A fraud model retrained monthly sees outcomes only for transactions it allowed. Customers it blocks can never prove it wrong. Recommenders that optimize for engagement narrow what people see. The book notes the part echo chambers played in election campaigns. The feedback-loop viz is a toy lender model. Equal true ability plus a biased starting score produces a lasting approval gap. The lender's own repayment data cannot reveal it.`,
      section: "predictive-analytics",
    },

    // ---- privacy-and-tracking ----
    {
      id: "surveillance-capitalism-privacy",
      term: "Surveillance and privacy",
      def: `A system that stores only what users explicitly enter serves those users. Tracking their behaviour as a side effect changes that. If the business model depends on that data, as advertising does, advertisers become the customers and users' interests come second. The book suggests swapping "data" for "surveillance" in everyday phrases, such as "real-time surveillance streams" or "our surveillance warehouse", to hear how they sound. <strong>Privacy</strong> is not secrecy. It is the freedom to choose what to reveal to whom, in which context. Tracking moves that decision from the person to the company. Shoshana Zuboff coined <em>surveillance capitalism</em> in a 2015 paper and popularized it in her 2019 book. DDIA's own framing is simply surveillance.`,
      problem: `Business models based on behavioural advertising turned incidental data into the product.`,
      why: `Behavioural data is called an asset, but it is also a liability and a source of power. It can leak, be stolen, be sold by brokers, or be demanded by a future government with different values. Companies keep their inferences secret because revealing them would feel creepy. People therefore cannot know who sees what about them. Data about one person also reveals others who never agreed: contacts, relatives, and people nearby. Bruce Schneier has compared data to the pollution problem of the information age. The book echoes this with its Industrial Revolution analogy: growth first, regulation decades later.`,
      ex: `The 2017 Equifax breach exposed personal data, including Social Security numbers, for about 147 million people. They had never chosen to give that data to Equifax. A personality-quiz app harvested data on up to 87 million Facebook users, mostly from friends of the people who installed it. The FTC fined Facebook $5 billion in 2019. Strava's public heatmap of aggregated workouts revealed the layouts of military bases in January 2018.`,
      section: "privacy-and-tracking",
    },
    {
      id: "consent-and-choice",
      term: "Consent and freedom of choice",
      def: `Meaningful consent requires two things: understanding what is collected and how it is used, and having a real alternative to agreeing. Opaque policies, one-sided terms, and network effects make most consent to tracking nominal, or in name only.`,
      problem: `Services collect behavioural data under 'consent' that users can't evaluate or practically refuse.`,
      why: `Users cannot consent to what they don't understand. Privacy policies obscure more than they reveal. The service sets the terms instead of negotiating them, and data flows one way rather than as part of a reciprocal relationship. Declining is no real choice when network effects make a service a prerequisite for social and professional life. Opting out becomes a privilege of people with enough time and knowledge. One person's consent can also expose other people's data.`,
      ex: `In the Cambridge Analytica case, people who installed the quiz app agreed to share data. But most affected profiles belonged to their friends, who never saw a consent screen. Apple's App Tracking Transparency (iOS 14.5, April 2021) made cross-app tracking require each user's explicit opt-in per app.`,
      section: "privacy-and-tracking",
    },
    {
      id: "data-minimization",
      term: "Data minimization and purpose limitation",
      def: `Collect only the data needed for a specified, explicit purpose, and delete it when that purpose is served. The 1995 EU Data Protection Directive and GDPR both codify this approach.`,
      problem: `Data kept 'because it might be useful' becomes a liability. It can leak, be re-identified, be repurposed, or be demanded by a future government.`,
      why: `This conflicts with the big-data habit of collecting everything and finding uses later. It also conflicts with this chapter's own architecture: an immutable log kept forever is the opposite of storage limitation. So you must design deletion in. Delete per-user encryption keys on request, a technique called crypto-shredding. Use log compaction with tombstones, and retention limits on raw logs and backups. Send deletion events to every index, cache, and warehouse (<a href="#/ch11/learn/state-and-immutability">Chapter 11</a>). "Anonymizing" is no substitute: hashed IDs are pseudonyms, and sparse data re-identifies people.`,
      ex: `Latanya Sweeney found that ZIP code, birth date, and sex single out most Americans. Her analysis of 1990 census data found about 87%; Philippe Golle's 2006 re-estimate was about 63%. Four spatio-temporal points uniquely identified 95% of 1.5 million people in a mobile-phone dataset (de Montjoye et al., 2013). AOL's 2006 "anonymized" search logs let <em>The New York Times</em> identify user No. 4417749. GDPR has applied since 25 May 2018. It codifies purpose limitation, data minimization, storage limitation, and erasure. Fines can reach 4% of global annual turnover.`,
      section: "privacy-and-tracking",
    },
  ],

  cheatsheet: [
    // ---- data-integration ----
    {
      title: "Systems of record vs derived data",
      type: "table",
      headers: ["", "System of record", "Derived data"],
      rows: [
        ["Role", "The authoritative copy. Each fact is written once, usually normalized", "A redundant transformation of other data, often denormalized"],
        ["Examples", "OLTP tables such as orders and accounts; an event-sourced log", "Search indexes, caches, materialized views, warehouse tables, ML models and features"],
        ["If lost or corrupted", "Restore from backup. Otherwise the data is gone", "Throw it away and recompute it from the source"],
        ["Freshness", "Defines the current authoritative state, or \"now\"", "Lags its source by the pipeline delay. This is a timeliness issue"],
        ["When copies disagree", "The system of record wins by definition", "The derivation or pipeline has a bug. This is an integrity issue"],
        ["Could you rebuild it from something else?", "No", "Yes"],
      ],
      note: "For each kind of data, ask where it is written first. Then ask in what order changes reach every derived view.",
    },
    {
      title: "Derived data vs distributed transactions",
      type: "table",
      headers: ["", "Distributed transactions (2PL + 2PC/XA)", "Log-based derived data"],
      rows: [
        ["Ordering of writes", "Two-phase locking (Chapter 7)", "The write's position in the log"],
        ["Atomicity", "Atomic commit with two-phase commit, or 2PC (Chapter 9)", "Deterministic retry plus idempotent consumers gives effectively-once processing"],
        ["Timeliness", "Immediate. You read your own writes everywhere", "Asynchronous. Views lag, with no cross-view read-your-writes by default"],
        ["Failure behaviour", "A slow participant or crashed coordinator blocks or aborts everyone. Locks can remain in doubt", "A failed consumer falls behind, then catches up from its offset. Others are unaffected"],
        ["Heterogeneous systems", "Every store must support XA, a lowest-common-denominator protocol. Many don't", "Any system that can consume a log"],
        ["Coupling", "Tight. Every participant must be up", "Loose, both between systems and between teams"],
        ["Typical stack", "Java EE app server + XA datasources + JMS broker", "Postgres → Debezium → Kafka → Elasticsearch, Redis, warehouse"],
      ],
      note: "The book favours the log for integrating different systems and accepts weaker timeliness. Integrity comes from request IDs and deterministic derivations.",
    },
    {
      title: "Ordering across logs",
      type: "list",
      items: [
        "<strong>One log = one order</strong> for every consumer. Lag delays events but never reorders them. The price is a single sequencer for all events.",
        "<strong>Kafka orders only within a partition</strong>. There is no order across partitions or topics.",
        "There is <strong>no order for free</strong> across partitions, datacenters with a leader per region, microservices, or offline clients. Deciding total order is total order broadcast, equivalent to consensus (Chapter 9).",
        "Fix 1: <strong>co-partition</strong> causally related events in the same topic with the same key. This works when one key captures the dependency.",
        "Fix 2: add <strong>explicit causal metadata</strong>. The later event names the version or event ID the user saw. The consumer waits until it has applied that version or event, with a timeout and safe default.",
        "Not a fix: <strong>wall-clock timestamps</strong> or a fixed sleep. Clocks skew (Chapter 8), and timestamps say nothing about events still in flight.",
        "<strong>Lamport timestamps</strong> work only if consumers wait until every input has passed the timestamp. Everything then waits for the slowest input.",
        "<strong>CRDTs</strong> converge state but can't recall a side effect such as a sent notification.",
      ],
    },

    // ---- reprocessing ----
    {
      title: "Lambda vs Kappa architecture",
      type: "table",
      headers: ["", "Lambda", "Kappa"],
      rows: [
        ["Proposed", "Nathan Marz, 2011, in \"How to beat the CAP theorem\". His book <em>Big Data</em> followed in 2015", "Jay Kreps, 2014, in \"Questioning the Lambda Architecture\""],
        ["Paths", "Batch layer + speed layer + serving layer. Two codebases", "One stream job and one codebase"],
        ["Source of truth", "An immutable, ever-growing master dataset", "A retained log with long retention, tiered storage, or an archive"],
        ["Latency", "Batch takes hours. The speed layer covers recent data with low latency. Approximation is optional", "One job processes history and live data. Replay runs faster than real time"],
        ["Merging outputs", "Queries merge batch and real-time views. Joins and sessions make this hard", "No merging. Each job version has one output table"],
        ["Fixing a bug", "Fix both codebases, then rerun the batch over history", "Start v2 from offset 0 into a new table. Switch reads, then delete v1"],
        ["Precondition", "An immutable master dataset", "The log retains full history. Use event-time windows and deterministic code"],
        ["Operational cost", "Run, tune, and debug two systems. Their logic can drift apart", "Run one system, but provide replay capacity and long retention"],
        ["Originally built with", "Hadoop for batch + Storm for speed", "Kafka + Samza. Today: Flink, Kafka Streams, Spark Structured Streaming, Beam"],
      ],
      note: "DDIA argues for unifying batch and stream in one system, the idea behind Kappa. Batch engines didn't disappear. The goal is one definition of each derivation.",
    },
    {
      title: "Unifying batch and stream: requirements",
      type: "list",
      items: [
        "<strong>Replay</strong> historical events through the same engine that handles live events. Use a log-based broker, or let the stream engine read HDFS or object storage.",
        "<strong>Exactly-once (effectively-once)</strong> semantics produce output as if no faults occurred (Chapter 11).",
        "<strong>Event-time windows</strong> group events by when they happened. Processing time is meaningless when replaying a year of events.",
        "Add <strong>determinism</strong>. Don't read wall clocks or call mutable services inside a derivation; put those inputs into events. Turn side effects off during replay.",
        "Apache Beam comes from the Dataflow Model (VLDB 2015) and runs on Flink, Spark, or Google Cloud Dataflow. Flink 1.12 (2020) added a batch execution mode for DataStream programs. Spark Structured Streaming arrived in 2.0 (2016) and was production-ready in 2.2 (2017).",
      ],
    },
    {
      title: "Gradual migration: the third rail",
      type: "list",
      items: [
        "Derive v2 from the retained log into a <strong>new</strong> store, next to v1.",
        "Let v2 catch up, then diff v1 against v2 on the same inputs.",
        "Shift reads gradually: 5% → 50% → 100%, by dashboard or user cohort.",
        "Keep v1 running for rollback. Every step stays reversible.",
        "Retire v1 when confident. Switch with an atomic pointer change, such as an Elasticsearch index alias.",
        "History: the Great Western Railway's (GWR) 7 ft &frac14; in broad gauge was converted using mixed-gauge, three-rail track. The last lines changed in May 1892.",
      ],
    },

    // ---- unbundling-databases ----
    {
      title: "Inside one database vs unbundled",
      type: "table",
      headers: ["Inside one database", "Unbundled equivalent", "Examples"],
      rows: [
        ["Replication log / write-ahead log (WAL)", "A durable, partitioned log that retains every event", "Kafka, Kinesis, Pulsar"],
        ["Getting changes out", "Change data capture (CDC) or event sourcing", "Debezium, DynamoDB Streams, MongoDB change streams"],
        ["Secondary or full-text index", "A specialized store fed by the log", "Elasticsearch, OpenSearch"],
        ["Materialized view", "A stream processor writing an output table", "Flink, Kafka Streams, ksqlDB, Materialize"],
        ["Trigger / stored procedure", "A consumer running application code", "Kafka Streams app, Flink job, a function triggered by a stream"],
        ["CREATE INDEX (snapshot + backlog + follow)", "Take a snapshot at a log position, then follow the log", "Debezium snapshots, Netflix DBLog"],
        ["Crash recovery from the log", "Replay from a committed offset or checkpoint", "Consumer offsets, Flink checkpoints"],
        ["One query interface over everything", "Federation, which unifies reads only", "Trino, PostgreSQL foreign data wrappers"],
      ],
    },
    {
      title: "Federated vs unbundled vs one integrated database",
      type: "table",
      headers: ["", "Federated", "Unbundled", "Single integrated database"],
      rows: [
        ["Unifies", "Reads, through one query interface over many stores", "Writes. Every change reaches every store through a log", "Both reads and writes, inside one product"],
        ["Mechanism", "Connectors and query pushdown to each source", "CDC feeds the log. Ordered, idempotent consumers apply its changes", "A shared storage engine, WAL, and transaction manager"],
        ["Consistency across stores", "Not addressed", "Views converge. They can lag but don't diverge", "Transactional and immediate"],
        ["Strength", "Ad-hoc joins and exploration across systems", "Use the best tool per access pattern. Faults stay local and teams decouple", "Simplest, with predictable performance for its intended workload"],
        ["Weakness", "Limited by the slowest source. Writes are not synchronized", "Many moving parts. Log schemas become contracts, and debugging spans systems", "No single product serves every access pattern well"],
        ["Examples", "Trino, postgres_fdw", "Postgres → Debezium → Kafka → Elasticsearch, Redis, warehouse", "PostgreSQL with full-text search and materialized views"],
      ],
      note: "If one database does everything you need, use it. Unbundle only when no single product fits.",
    },
    {
      title: "The unbundled database pattern",
      type: "list",
      items: [
        "The system of record is either an OLTP database whose changes leave through CDC, or the log itself (event sourcing).",
        "A durable, retained log such as Kafka carries every change in order, per partition. Key events by entity ID.",
        "The search index, cache, warehouse, and ML features are derived views maintained by consumers.",
        "Consumers process events in order, deterministically and idempotently. Rebuild any view from snapshot + log.",
        "Adding a view means adding a consumer. Bootstrap from a snapshot at a log position, then follow the log.",
        "Read-your-writes across views is not automatic. Read from the source, or wait until the consumer passes your write's offset.",
      ],
    },
    {
      title: "Synchronous RPC vs subscribing to a change stream",
      type: "table",
      headers: ["", "RPC on every request", "Subscribe + local copy"],
      rows: [
        ["Latency added", "One network round trip per request", "A local lookup, with no network call"],
        ["Availability", "If upstream is down, your requests fail or use a fallback", "If upstream is down, keep serving the last known state"],
        ["Upstream load scales with", "Your read rate", "The upstream's change rate"],
        ["Freshness", "As fresh as upstream, whose caches and replicas can also lag", "Behind by the stream delay. Record which version you used"],
        ["Bootstrapping", "Nothing to initialize", "Load a snapshot then follow the stream, or use a compacted topic"],
        ["Reprocessing history", "Calls return today's value", "Join with versioned history using a time-dependent stream-table join"],
        ["Use for", "Authoritative actions that must be current: reserve stock or authorize a card", "Reference data read often and changed rarely: rates, prices, profiles"],
      ],
    },

    // ---- write-path-read-path ----
    {
      title: "Write path vs read path",
      type: "list",
      items: [
        "The <strong>write path</strong> does eager work on every write: indexes, caches, materialized views. The <strong>read path</strong> does lazy work on every query. Derived data is where they meet.",
        "The spectrum: no index → index → cache popular results → precompute all possible queries → push results to the client. With no index, grep gives cheap writes but full scans. Precomputing every query gives one-lookup reads but impossible writes.",
        "More precomputation means cheaper reads and costlier writes. Freshness depends on the pipeline.",
        "Choose using the read/write ratio and query distribution. Precompute a page read 50,000 times a second and changed hourly. For an open-ended ad-hoc query space, compute on read and cache popular queries.",
        "Twitter's home timeline has the same trade-off (Chapter 1): fan-out on write vs merge on read.",
        "Push through server-sent events (SSE) or WebSockets extends the write path to the screen. Clients resume from the last offset or sequence number they saw.",
        "Reads as events: route queries through the stream processor as a stream-table join. This logs what users saw and answers multi-partition queries, such as Storm DRPC's URL reach and fraud scores.",
      ],
    },

    // ---- end-to-end-argument ----
    {
      title: "Where dedup happens (and its scope)",
      type: "table",
      headers: ["Mechanism", "Suppresses", "Scope ends at"],
      rows: [
        ["TCP sequence numbers", "Retransmitted copies of the same bytes", "One connection. A resent request is new data, even on a keep-alive connection"],
        ["Database transaction", "Partial effects of one attempt, through atomicity", "One attempt. A retry after a lost COMMIT reply runs again"],
        ["Two-phase commit", "Disagreement between the coordinator and participants", "The participants. The end user's client is outside this scope"],
        ["Kafka idempotent producer", "Duplicate batches from producer retries", "One producer session, identified by producer ID and epoch"],
        ["Kafka transactions (EOS, exactly-once semantics, 0.11, 2017)", "Duplicates in Kafka-to-Kafka read-process-write", "Kafka only. External side effects such as emails and HTTP calls aren't covered"],
        ["Flink checkpoints + transactional or idempotent sinks", "Duplicate output after recovery", "Those sinks only. Calls to external services from operators aren't covered"],
        ["SQS FIFO deduplication ID", "Repeated sends with the same ID", "A 5-minute deduplication interval"],
        ["Stripe Idempotency-Key", "Retried API requests with the same key", "The key's retention period. Keys may be pruned after 24 h"],
        ["Request ID from the client, checked with the effect", "Every retry of one logical operation", "End to end, for as long as the ID is kept"],
      ],
    },
    {
      title: "The request-ID pattern",
      type: "note",
      body: `<p>Generate the ID once per user intent on the client; check it in the <strong>same transaction</strong> as the effect.</p>
<pre><code>-- requests.request_id has a UNIQUE constraint
BEGIN;
INSERT INTO requests (request_id, payer, payee, amount)
     VALUES ('9b2f6c1e-...', 'alice', 'bob', 11.00);
UPDATE accounts SET balance = balance - 11.00 WHERE owner = 'alice';
UPDATE accounts SET balance = balance + 11.00 WHERE owner = 'bob';
COMMIT;</code></pre>
<p>A retry with the same ID fails the INSERT. The transaction aborts instead of moving $22. A concurrent duplicate waits for the first transaction, then fails. Check-then-insert in separate steps would let both through. Store the original response with the ID so retries get the same answer. A hash of the form fields works as an ID only if two separate, identical payments can't happen.</p>`,
    },

    // ---- enforcing-constraints ----
    {
      title: "Enforcing constraints without 2PC",
      type: "list",
      items: [
        "Uniqueness needs <strong>one decision point per value</strong>, which requires consensus. Asynchronous multi-leader replication can't enforce it. CRDTs merge claims but can't reject one.",
        "<strong>Partition by the constrained value</strong>: normalized username, seat ID, or account ID.",
        "A <strong>single-threaded processor per partition</strong> decides in log order, then emits accept or reject.",
        "The <strong>client waits</strong> for the outcome event matching its request ID before confirming.",
        "Checkpoint processor state <strong>atomically with the input offset</strong>.",
        "For <strong>multi-partition operations</strong>, one log append is the commit point. Deterministically split the request into instructions tagged with its request ID. Each partition applies them idempotently. Readers may briefly see the debit without the credit.",
        "For overdrafts, validate in the payer's partition <strong>before</strong> the request enters the log.",
        "Use <strong>loose constraints + apologies</strong> where the apology is cheap.",
      ],
    },

    // ---- timeliness-and-integrity ----
    {
      title: "Timeliness vs integrity",
      type: "table",
      headers: ["", "Timeliness", "Integrity"],
      rows: [
        ["Definition", "Users observe an up-to-date state", "No corruption: nothing lost, duplicated, contradictory, or invented. Derived data matches its source"],
        ["A violation looks like", "A stale read, a pending item, or a view a few seconds behind", "A wrong total, a double-applied debit, or a vanished charge"],
        ["Heals by waiting?", "Yes. This is eventual consistency", "No. It stays until detected and repaired: perpetual inconsistency"],
        ["Example", "Search misses a product added a second ago. Yesterday's card purchase isn't on the statement yet", "The statement balance isn't the sum of its transactions"],
        ["How much it matters", "Annoying, though sometimes it must be bounded", "Usually severe. Protect it everywhere"],
        ["Mechanisms", "Monitor lag. For read-your-writes, wait for the consumer to pass your offset. Use synchronous coordination where needed", "Request IDs end to end, idempotence, deterministic derivations, immutable events, reprocessing, audits"],
        ["In ACID transactions", "Usually bundled in, for example through linearizable reads on one node", "Bundled in through atomic commit"],
        ["In asynchronous dataflow", "Not guaranteed unless you build it", "Central, through effectively-once processing"],
      ],
    },
    {
      title: "Does this invariant need coordination?",
      type: "table",
      headers: ["Invariant", "If briefly violated, users see", "Cost of an apology", "Mechanism"],
      rows: [
        ["Unique username", "Two accounts with one name", "Awkward: ask one user to rename", "Usually coordinate per normalized name, using a log partition or conditional write"],
        ["Assigned concert seat", "Two buyers holding tickets for one seat", "High: two people arrive at the venue with one seat", "Coordinate per seat or per event partition"],
        ["Merchandise stock ≥ 0", "An order for an item that's out of stock", "Low: back-order or refund, processes needed anyway for damaged stock", "Loose: accept the order, reconcile asynchronously, apologize"],
        ["Prepaid wallet ≥ 0", "A negative balance", "Real money lost", "Validate in the payer's partition before accepting"],
        ["Order references an existing customer", "An orphaned order, only if a customer is deleted concurrently", "Low to medium", "None for inserts. Process deletes in the same partition, or soft-delete"],
        ["Order total = sum of items", "A wrong total", "An integrity bug", "None. Derive the total deterministically from one order event"],
        ["Passengers ≤ seats on a flight", "An overbooked flight", "Compensation at the gate, with US DOT minimums", "Loose on purpose: overbook and compensate"],
      ],
      note: "Bailis et al.'s invariant confluence test: take any two valid states that diverged from a common valid state. If they always merge into a valid state, the invariant needs no coordination.",
    },
    {
      title: "Integrity without distributed transactions: four ingredients",
      type: "list",
      items: [
        "Represent each write as <strong>one message</strong>. Append it atomically, event-sourcing style.",
        "Derive every other state update from that message with <strong>deterministic</strong> functions.",
        "Pass a <strong>client-generated request ID</strong> through every stage to suppress duplicates end to end.",
        "Keep messages <strong>immutable</strong>. Reprocess derived data to recover from bugs.",
      ],
    },
    {
      title: "Correctness principles",
      type: "list",
      items: [
        "<strong>Idempotence</strong>: make retries safe with an ID generated once per logical operation.",
        "<strong>End-to-end</strong>: lower-layer guarantees only cover their own scope. Optimize with them, but close the loop at the endpoints using IDs and checks.",
        "<strong>Integrity over timeliness</strong>: correct-but-stale beats fast-but-wrong. Pay for timeliness only where users need it.",
        "<strong>Keep raw immutable events</strong> so any view can be recomputed.",
        "<strong>Deterministic derivations</strong>: put clock readings, exchange rates, and random seeds into events, not consumer code.",
        "<strong>Verify</strong> by reconciling derived data with its source and restoring backups.",
        "<strong>Make staleness explicit</strong> in the UI or API with labels such as \"as of\" and \"pending\" when results may lag.",
      ],
    },

    // ---- trust-but-verify ----
    {
      title: "Verification checklist (trust, but verify)",
      type: "list",
      items: [
        "Reconcile counts and sums per partition or day between the source and every derived store. Compare only up to a watermark, a point both stores have passed.",
        "Compare per-range hashes, Merkle style, to find differing ranges cheaply.",
        "Recompute a random sample of derived records from raw events with independent code, then diff the results.",
        "Alert when invariants break: debits = credits, no negative stock, every derived row has a source.",
        "Scrub replicas and verify checksums in the background, as HDFS and S3 do.",
        "Restore backups into a test environment on a schedule. A backup you have never restored is a hope, not a backup.",
        "Track lag (timeliness) separately from mismatches (integrity).",
        "Where trust is low, add tamper evidence with hash chains, Merkle trees, or transparency logs such as Certificate Transparency and Git.",
      ],
    },

    // ---- predictive-analytics ----
    {
      title: "Bias and feedback loops: what to know",
      type: "list",
      items: [
        "Models <strong>extrapolate the past</strong>, including its discrimination.",
        "<strong>Proxies</strong>: postal code or IP address can predict race. Dropping protected attributes isn't enough.",
        "<strong>Selective labels</strong>: denied applicants never produce outcomes, so the data can't show a denial was wrong. Use exploration or holdout slices to observe those outcomes.",
        "<strong>Feedback loops</strong>: decisions shape the next training data. Examples include the credit-score-in-hiring spiral and recommendation echo chambers.",
        "<strong>Algorithmic prison</strong>: shared models and data can exclude a person everywhere at once, with little recourse.",
        "<strong>Fairness criteria conflict</strong> when base rates differ between groups. Calibration within groups can conflict with equal error rates across them (Kleinberg et al. 2016; Chouldechova 2017).",
        "COMPAS (ProPublica, 2016): about 45% of Black defendants who didn't reoffend were labelled higher risk, versus about 23% of white defendants. Northpointe disputed the analysis.",
        "<strong>Outcome test</strong>: if approved members of one group repay more often, that group may face a stricter bar. This is a warning sign, not proof, because of infra-marginality.",
        "\"Machine learning is like money laundering for bias\" is Maciej Ceglowski's line from his 2016 talk \"The Moral Economy of Tech\".",
      ],
    },
    {
      title: "Ethical checklist for data systems",
      type: "list",
      items: [
        "What data are we collecting, for what stated purpose, and did users meaningfully consent?",
        "Could our model encode bias? Have we measured error rates across demographic groups?",
        "Could a feature be a proxy for a protected trait (postal code, IP address)?",
        "What happens when predictions are wrong, and to whom?",
        "Can denied people ever prove the model wrong? This is the selective-labels problem, and exploration or holdout slices help.",
        "Are we creating feedback loops that reinforce existing disadvantage?",
        "Is there an explanation and an appeal path, with a human who can override the decision?",
        "What's our plan if the data leaks?",
        "Can we honour deletion in every derived view and backup, using techniques such as crypto-shredding?",
        "Would this still be OK under a different future government?",
        "Could we solve the problem with less data, coarser data or shorter retention?",
      ],
    },

    // ---- privacy-and-tracking ----
    {
      title: "Privacy engineering",
      type: "list",
      items: [
        "<strong>Pseudonymized ≠ anonymized</strong>: hashed IDs can be linked across records and brute-forced. GDPR still treats pseudonymized data as personal data.",
        "<strong>Quasi-identifiers</strong> can re-identify people. ZIP code + birth date + sex singled out about 87% of Americans in Sweeney's work on 1990 census data. Golle's 2006 estimate was about 63%.",
        "<strong>Sparse data is a fingerprint</strong>. Netflix Prize ratings were matched to IMDb reviews in 2008. Four location points identified 95% of 1.5 million people (de Montjoye et al., 2013). AOL user No. 4417749 was identified in 2006.",
        "<strong>Aggregates can leak</strong>: Strava's 2018 heatmap revealed military bases.",
        "<strong>Minimize</strong>: collect for a stated purpose. Coarsen time and location, and set a retention period per field.",
        "<strong>Deletion in a log-centric system</strong>: delete per-user encryption keys on request (crypto-shredding). Use compaction with tombstones and bounded retention for raw logs and backups. Every index, cache, and warehouse must obey deletion events.",
        "<strong>Differential privacy</strong> puts a provable bound on what released statistics reveal about one person. It costs accuracy and consumes a privacy budget. It was used for 2020 US Census data products.",
        "<strong>Consent</strong> needs real understanding and a real alternative. One person's data also reveals information about others.",
      ],
    },

    // ---- reference ----
    {
      title: "Numbers and dates to remember",
      type: "list",
      items: [
        "Lambda: Marz, 2011. Kappa: Kreps, July 2014. Kleppmann presented \"Turning the database inside-out\" at Strange Loop 2014.",
        "End-to-end argument: Saltzer, Reed and Clark, ACM TOCS, 1984.",
        "Kafka exactly-once (KIP-98): 0.11, 2017. Kafka tiered storage (KIP-405) reached early access in 3.6 and production readiness in 3.9.",
        "SQS FIFO deduplication interval: 5 minutes. Stripe idempotency keys may be pruned once 24 hours old.",
        "Elasticsearch refreshes about once a second by default. Since 7.0, shards idle for 30 s skip scheduled refreshes.",
        "Polling: 1 million clients every 5 s = 200,000 requests/s.",
        "GWR gauge conversion was completed in May 1892: 7 ft &frac14; in → standard 4 ft 8&frac12; in.",
        "LMAX reported about 6 million orders/s on one business-logic thread in Fowler's 2011 article. This is a 2011 claim, not a benchmark.",
        "GitLab, January 2017: about 6 hours of database data was lost. Five backup and replication mechanisms were not working as assumed.",
        "EU Data Protection Directive: 1995. GDPR became applicable on 25 May 2018, with fines up to 4% of global annual turnover.",
        "COMPAS (ProPublica, 2016): about 45% of Black vs 23% of white non-reoffenders were labelled higher risk.",
      ],
    },
    {
      title: "Formulas and rules of thumb",
      type: "note",
      body: `<p><span class="formula">polling load = clients &divide; poll interval</span> 1,000,000 &divide; 5 s = 200,000 requests/s, almost all of them answering "no change".</p>
<p><span class="formula">precompute when R &times; (read cost saved) &gt; W &times; (extra write cost)</span> where R and W are reads and writes per second for that data.</p>
<p><span class="formula">staleness of a derived view &asymp; consumer lag (as time) + the store's own refresh delay</span></p>
<p><span class="formula">delay from waiting on Lamport timestamps &asymp; lag of the slowest input</span></p>
<p><span class="formula">ledger audit: &Sigma; debits = &Sigma; credits, per request ID, once both sides are applied</span></p>`,
    },
  ],

  interview: [
    // ---- data-integration ----
    {
      id: "q-sync-search-cache",
      q: "Design how a product catalog stored in PostgreSQL stays in sync with an Elasticsearch index and a Redis cache. Prices change often and search must never show a deleted product for long.",
      diff: "medium",
      section: "data-integration",
      a: `<p>Use PostgreSQL as the <strong>one system of record</strong>, with one ordered stream of its changes. Elasticsearch and Redis are derived views of that data. The application should not write to all three itself.</p>
<p><strong>Dual writes break this.</strong> Suppose the request handler writes Postgres, then Elasticsearch, then Redis. Two concurrent price updates can reach the stores in different orders: Postgres ends at $14, while the index ends at $12 permanently. A crash or timeout between writes can also update one store and skip another. Nothing reports an error, and the next bulk-import script will forget one of the writes.</p>
<p><strong>Design</strong>:</p>
<ol><li><strong>Postgres is the system of record.</strong> Capture changes from its write-ahead log (WAL) with change data capture (CDC), using Debezium on logical decoding. If you want explicit domain events instead of raw rows, write a transactional outbox row in the same transaction as the change.</li>
<li><strong>Publish to Kafka keyed by product ID.</strong> Every change to one product then lands in one partition, in commit order. Kafka guarantees order only within a partition, so this key preserves per-product order.</li>
<li><strong>Make consumers idempotent and version-aware.</strong> The indexer upserts by product ID. It uses the source log sequence number (LSN) or a row version as an external version, so it ignores a redelivered or older update. Deletes arrive as tombstones and become index deletes.</li>
<li><strong>Invalidate the cache rather than update it.</strong> Delete the key on change, and let the next read repopulate it from Postgres. Alternatively, update with a compare-and-set on the version. Blind sets from two consumers can race.</li>
<li><strong>Bootstrap and rebuild with a snapshot plus a stream.</strong> Take a consistent snapshot at a known LSN, then apply changes from that LSN. Use Debezium snapshots, or DBLog-style chunked snapshots interleaved with the log. For a new mapping, build a fresh index in parallel and switch an alias atomically.</li></ol>
<p><strong>Staleness</strong>: consumer lag now sets the staleness budget. Monitor it in seconds as an SLO. For example, require deletes to appear in search within a few seconds at p99. Elasticsearch also makes writes searchable only at its next refresh, about once a second by default. If that is too slow for removals such as a recalled product, filter search hits against the cache or database at read time. An admin who must see their own edit can read that page from Postgres, or wait until the indexer has passed the write's LSN.</p>
<p><strong>Verification</strong>: run periodic reconciliation between Postgres and the index. Compare counts and sampled checksums per product range. Keep a scripted full reindex too, because a derived view you can't rebuild isn't really derived.</p>`,
      followups: [
        "How do you rebuild the index with a new mapping without downtime?",
        "What if two updates for the same product arrive out of order at the indexer?",
        "How would an admin see their own edit in search immediately? (see <a href=\"#/ch12/interview/q-read-your-writes-derived-views\">the read-your-writes question</a>)",
        "Cache: update or invalidate on change, and why?",
      ],
      pitfalls: [
        "Writing to Postgres then Elasticsearch in the request handler",
        "Partitioning the topic randomly so updates for one product reorder",
        "Non-idempotent consumers that break on redelivery",
        "No plan for full reindex or reconciliation",
      ],
    },
    {
      id: "q-cross-service-causality",
      q: "A notification consumer reads posts from one Kafka topic and friendship changes from another. Occasionally someone is notified about a post written after they were removed from the author's audience. Why does this happen, and how do you fix it?",
      diff: "hard",
      section: "data-integration",
      a: `<p><strong>Kafka orders messages only within a partition.</strong> Posts and friendship changes are in different topics, so nothing defines their relative order. The consumer reads each topic at its own pace. A rebalance, a slow broker or a backlog can make the friendships partition lag. The consumer then joins the post with an old friend list that still contains the removed person, and sends the notification. This is the book's unfriend example. A sent notification can't be recalled.</p>
<p>A single global log would order everything, but one sequencer for all events would cap throughput. It also doesn't fit services that own separate logs. Those are the limits of total ordering. The fixes, roughly from most to least preferred:</p>
<ul><li><strong>Co-locate causally related events.</strong> If the dependency stays within one entity, put both event types in one topic. Partition that topic by the same key, the author's ID. The consumer then sees the unfriend before any later post. This works only when one key captures the dependency.</li>
<li><strong>Make the dependency explicit.</strong> The post carries the friend-list version that the author's client had when posting, or the ID of the last friendship event. The notifier holds the post until its own copy of that author's friend list reaches that version. It then filters recipients. Add a timeout with a safe default, such as drop or re-check, because the awaited event might never arrive.</li>
<li><strong>Re-check at action time.</strong> Read the friendship from the source of truth just before sending. This is simple, but it adds latency and coupling to every notification. It is still racy unless that read is linearizable.</li>
<li><strong>Use logical clocks plus waiting.</strong> Lamport timestamps give an order consistent with causality. But when the post arrives, the consumer can't know that an earlier-timestamped unfriend is still in flight. It must wait until every input has advanced past the post's timestamp, using a watermark per input. The slowest input therefore delays everything.</li></ul>
<p><strong>Wall-clock timestamps don't work.</strong> Clock skew can reorder them (Chapter 8), and a timestamp says nothing about events still in transit. A fixed sleep is only a bet on lag. CRDTs and merging state later make state converge, but they can't unsend a notification. Side effects need the dependency check <em>before</em> acting.</p>`,
      followups: [
        "What if the event you're waiting for never arrives?",
        "How would you choose partition keys to avoid the problem?",
        "Why don't Lamport timestamps alone solve it?",
      ],
      pitfalls: [
        "Assuming Kafka guarantees order across topics or partitions",
        "Sorting by wall-clock timestamps",
        "Adding a fixed sleep before acting",
        "Proposing a single global log without discussing its throughput limit",
      ],
    },
    {
      id: "q08",
      q: "Tie it all together: what's Kleppmann's big-picture vision for building correct data systems?",
      diff: "hard",
      section: "data-integration",
      a: `<p>Kleppmann's vision is a set of principles, not a product:</p>
<ol><li><strong>Integrate by deriving.</strong> Choose a system of record for each kind of data. Record every write in one ordered log, either the log itself or a database's change stream through CDC. Make every other store a deterministic derived view. Views can lag but can't diverge.</li>
<li><strong>Keep raw events and reprocess.</strong> Retained history lets you rebuild or restructure any view. Run new code from the start of the log into a new view beside the old one. One codebase for batch and stream replaces Lambda's two.</li>
<li><strong>Unbundle the database.</strong> Together, the log, stream processors and specialized stores do the work of one database's replication log, index maintenance and materialized views. Application code becomes a derivation function. Subscribing to streams replaces many synchronous RPCs.</li>
<li><strong>Move the write/read boundary deliberately.</strong> Indexes, caches and materialized views are where the write path meets the read path. Pushing changes to clients extends the write path to the screen.</li>
<li><strong>Build correctness end to end.</strong> TCP, transactions and broker exactly-once are valuable infrastructure guarantees, but each has a limited scope. The application closes the loop with request IDs generated by the client and checked atomically with the effect. It enforces constraints by processing a log partition in sequence.</li>
<li><strong>Protect integrity always, and timeliness where it pays.</strong> Avoid coordination by default. Use consensus only where an apology would be too expensive, such as a double-sold seat. Elsewhere, use loose constraints with compensation.</li>
<li><strong>Trust, but verify.</strong> Immutable events and deterministic derivations make audits possible. Reconcile derived data with its source, and restore backups.</li>
<li><strong>Take responsibility.</strong> The same pipelines make decisions about people and record their behaviour. Design for accountability, watch for feedback loops, collect less and delete on time.</li></ol>
<p><strong>Serializable transactions still belong</strong> inside one partition or one service's database. There they are cheap and make invariants simple. The argument is against heterogeneous distributed transactions, not against ACID.</p>`,
      followups: [
        "Where would you still use serializable transactions?",
        "What does a user lose compared with a single ACID database?",
        "Which parts of this vision have become easier to build since 2017?",
      ],
      pitfalls: [
        "Saying infrastructure is merely best-effort and can't be trusted at all (its guarantees are real, just scoped)",
        "Presenting \"everything is a Kafka topic\" as the goal regardless of scale",
        "Ignoring the timeliness cost: no read-your-writes across views by default",
      ],
    },

    // ---- reprocessing ----
    {
      id: "q02",
      q: "Compare Lambda and Kappa architectures.",
      diff: "hard",
      section: "reprocessing",
      a: `<p><strong>Lambda</strong> comes from Nathan Marz's 2011 post "How to beat the CAP theorem" and later the book <em>Big Data</em>. Incoming data is appended to an immutable <strong>master dataset</strong>. A <strong>batch layer</strong> (Hadoop) periodically recomputes batch views from all of it. A <strong>speed layer</strong> (Storm) processes events since the last batch run, covering recent data with low latency. It may use approximations, but that's optional. A <strong>serving layer</strong> makes the batch views queryable. Queries merge the batch and real-time views.</p>
<ul><li><strong>What it got right</strong>: raw events are immutable and views can be recomputed. You fix a logic bug by recomputing.</li>
<li><strong>The book's critiques</strong>: you must write every piece of logic in two frameworks and keep them identical. Summingbird-style abstractions help, but you still operate two systems. Merging outputs is easy for windowed counts, but hard for joins and sessions. Full recomputation eventually gets so expensive that batch layers go incremental. That brings back window-boundary and straggler problems.</li></ul>
<p><strong>Kappa</strong> is the name Jay Kreps gave, in "Questioning the Lambda Architecture" (2014), to keeping only the stream path. To reprocess, run a second instance of the job from the start of the retained log into a new output table. Switch readers when it has caught up, then delete the old job and table.</p>
<ul><li><strong>Preconditions</strong>: the log must retain full history, or you must be able to replay from an archive. You need event-time windows and deterministic code. Sinks must be idempotent or versioned. Switch off side effects during replay. You also need capacity to replay much faster than real time.</li></ul>
<p><strong>Today</strong>, unified engines such as Flink, Spark Structured Streaming and Beam have made the single-codebase approach practical. So has cheaper long retention through Kafka tiered storage, Iceberg and Delta tables. This is what DDIA argues for: unify batch and stream in one system. Batch warehouses and lakehouses are still common for large recomputations. The goal is one definition of each derivation that can run in either mode, not "never batch".</p>`,
      followups: [
        "How do you reprocess without side effects?",
        "What if retention is short?",
        "How do you switch readers from the old output to the new one safely?",
      ],
      pitfalls: [
        "Fixing only one Lambda layer",
        "Processing-time windows during replay",
        "Defining the speed layer as \"approximate\" (approximation is optional)",
      ],
    },
    {
      id: "q-fix-a-year-of-history",
      q: "Your analytics platform uses a Lambda architecture. A nightly Spark batch job and a Flink speed layer each have their own implementation of the metrics. A metric definition turns out to have been wrong for a year. Walk through fixing it. Would you move to a single-codebase, Kappa-style design? Argue your position.",
      diff: "medium",
      section: "reprocessing",
      a: `<p><strong>Fixing it under Lambda</strong> takes both layers:</p>
<ol><li><strong>Fix both implementations and prove they agree.</strong> Move the metric definition into a shared library or a Summingbird-style abstraction. Run golden test datasets through both the Spark and the Flink code, and diff the outputs.</li>
<li><strong>Rerun the batch over the year.</strong> Read from the immutable master dataset in the data lake. Write new batch views rather than overwriting the old ones.</li>
<li><strong>Deploy the speed-layer fix.</strong> Check the serving layer's time boundary. The speed layer must cover exactly what the batch views don't. Otherwise, the merge double-counts or leaves a gap.</li>
<li><strong>Compare and communicate.</strong> Diff old against new, and explain the changed numbers to stakeholders. Keep the old views until people agree.</li></ol>
<p>Fixing only the speed layer is the classic mistake. The next batch run silently replaces the corrected numbers with the old definition. Or the metric jumps when data moves from one layer to the other.</p>
<p><strong>A single-codebase design</strong> uses one implementation on an engine that runs over bounded and unbounded inputs. Examples are Flink in batch or streaming mode, Beam, and Spark Structured Streaming. Replaying a year needs the raw events. Keep them in Kafka with tiered storage, or in an archive in object storage or an Iceberg or Delta table. Read them through the same code.</p>
<ul><li><strong>Use event-time windows.</strong> Otherwise, a year of replayed events lands in today's window.</li>
<li><strong>Use deterministic code</strong> and <strong>versioned or idempotent sinks</strong>.</li>
<li><strong>Switch off side effects</strong> such as alerts and emails during replay.</li>
<li><strong>Roll out like the railway gauge change.</strong> Have v2 write new tables side by side with v1. Diff v1 against v2. Move dashboards over gradually, and keep v1 for rollback. Then retire it.</li>
<li><strong>Allow enough capacity</strong> to replay much faster than real time without starving production jobs.</li></ul>
<p><strong>The argument</strong>: two implementations of one metric just caused a year-long error. That is Lambda's core cost. The counter-arguments are the migration effort, and that a batch engine can be cheaper for a huge one-off recomputation. So I'd aim for one definition that runs in both modes, and I'd keep batch execution where it's cheaper. For a short, recent bug in a pure streaming job, see <a href="#/ch11/interview/q-reprocess-after-bug">Chapter 11's reprocessing question</a>.</p>`,
      followups: [
        "How do you prove the batch and stream implementations compute the same thing?",
        "Raw events older than 90 days were deleted: what now?",
        "How do you avoid re-sending emails or re-charging cards during replay?",
        "How do you roll the corrected numbers out to stakeholders?",
      ],
      pitfalls: [
        "Fixing only the speed layer (the next batch run silently undoes it)",
        "Replaying with processing-time windows, so a year of events lands in today's window",
        "Overwriting the live table in place with no side-by-side comparison or rollback",
      ],
    },

    // ---- unbundling-databases ----
    {
      id: "q01",
      q: "What does Kleppmann mean by 'unbundling the database'?",
      diff: "hard",
      section: "unbundling-databases",
      a: `<p>A database bundles several functions behind one interface and keeps them consistent for you. These include storage, a replication log, secondary indexes and materialized views. They also include triggers, a query planner and a transaction manager. <code>CREATE INDEX</code> is the template. Take a consistent snapshot and build the index. Apply the writes made in the meantime, then maintain the index on every commit.</p>
<p><strong>Unbundling</strong> rebuilds that machinery across systems. A durable log such as Kafka becomes the replication log, fed by CDC or event sourcing. Stream processors handle index maintenance and trigger logic. Specialized stores hold the indexes and views: Elasticsearch for text, a column store for analytics, Redis for low-latency reads, and a graph store for relationships. To add a capability, add a consumer that bootstraps from a snapshot and follows the log. Don't add another dual write.</p>
<p><strong>Federated vs unbundled</strong>: a federated system, such as Trino or PostgreSQL foreign data wrappers, unifies <em>reads</em>. It gives many stores one query interface, but does nothing to keep their writes consistent. Unbundling unifies <em>writes</em>, which is the harder problem.</p>
<p><strong>The stores stay in sync</strong> through an asynchronous log with ordered, idempotent consumers, not distributed transactions. A failed consumer falls behind and catches up without affecting the producer or the other consumers. Different teams can own different consumers.</p>
<p><strong>There are real costs.</strong> You don't get read-your-writes across views by default, because the index lags the database. You have more systems to operate and monitor, and data is harder to debug across many hops. Schemas on the log become public contracts, so use a schema registry. Many companies run exactly this stack: Postgres → Debezium → Kafka → Elasticsearch, Redis and Snowflake. But if one database meets all your needs, use it.</p>`,
      followups: [
        "When would you not unbundle?",
        "How do you add a new derived store for existing data?",
        "Why did the consumer act on an effect before its cause? (see <a href=\"#/ch12/interview/q-cross-service-causality\">the cross-service causality question</a>)",
      ],
      pitfalls: [
        "Describing it as dual writes to several stores",
        "Ignoring idempotence and ordering",
        "Claiming a federated query layer keeps the stores' writes consistent",
      ],
    },
    {
      id: "q-rpc-vs-subscribe",
      q: "A checkout service needs current exchange rates and catalog prices for every purchase. Should it call those services synchronously, or subscribe to their change streams and keep local copies? What are the trade-offs?",
      diff: "medium",
      section: "unbundling-databases",
      a: `<p>For reference data such as rates and catalog prices, my default is to subscribe and keep local copies. I would keep synchronous calls for actions that must be authoritative at that instant, such as reserving stock or authorizing a card. The choice is where to do the lookup. A synchronous call puts it over the network on the <strong>read path</strong> of every purchase. A subscription moves it onto the <strong>write path</strong> of the rate and catalog data.</p>
<p><strong>Synchronous RPC</strong></p>
<ul><li>It is simple and as fresh as the upstream. Even that isn't perfectly fresh, because the upstream has its own caches and replicas.</li>
<li>It adds a network hop to every checkout and couples availability. If the rates service is down, checkout is down.</li>
<li>Upstream load scales with checkout traffic. Caches, timeouts, circuit breakers and fallbacks can mitigate this, but they reintroduce staleness anyway.</li></ul>
<p><strong>Subscribe to change streams (the book's dataflow approach)</strong></p>
<ul><li>Consume the rate and catalog streams, using domain events or CDC, into a local table. The purchase becomes a local lookup: a stream-table join.</li>
<li>Lookups are fast and survive upstream outages. Upstream load scales with the <em>change</em> rate, not the read rate. Paraphrasing the book: the fastest, most reliable network request is the one you don't make.</li>
<li>The copy lags, so define acceptable staleness and <strong>record which rate version</strong> each purchase used. New instances must bootstrap from a snapshot plus a stream, or from a compacted topic. You also pay for storage. The stream's schema becomes a public contract, and lag monitoring becomes essential.</li></ul>
<p><strong>The time-dependence trap</strong>: a purchase joins with the rate <em>as of the purchase time</em>. If you reprocess last month's purchases, join against historical rate versions, not today's table. See Chapter 11's time-dependent joins.</p>
<p><strong>A promised price needs special handling.</strong> For a quote shown to the customer, store the quote ID with its rate and expiry. Validate it at purchase time, so lag can't change what the customer agreed to.</p>`,
      followups: [
        "A rate moves sharply while the local copy lags by 3 seconds: what happens?",
        "How does a new instance bootstrap its local copy?",
        "How would you reprocess last month's purchases correctly?",
      ],
      pitfalls: [
        "Ignoring staleness and not recording which version was used",
        "Re-joining historical purchases with today's rates",
        "Assuming RPC means always fresh (the upstream's own caches and replicas lag too)",
      ],
    },

    // ---- write-path-read-path ----
    {
      id: "q-precompute-and-push",
      q: "Design the backend for a live sports scoreboard that millions of fans keep open, plus an endpoint for ad-hoc historical stats. What do you precompute on write, and what do you compute on read? How do updates reach open browsers?",
      diff: "medium",
      section: "write-path-read-path",
      a: `<p>Precompute each live score on the write path, and push changes to connected clients. Compute ad-hoc historical stats on read. In other words, choose where the write path meets the read path for each kind of data.</p>
<p><strong>The live score</strong> is tiny, extremely hot and changes rarely compared with how often it is read. Materialize one small view per match, and update it when a scoring event arrives. Polling is the read-path alternative, and it is wasteful. If 1 million viewers poll every 5 seconds, they generate 200,000 requests per second for data that changes every few minutes.</p>
<ul><li><strong>Fan-out tier</strong>: score events go into a log partitioned by match ID. Stateless gateway servers hold the SSE or WebSocket connections. Each gateway subscribes to the matches its clients are watching.</li>
<li><strong>Sequence numbers</strong>: every update carries a per-match sequence number, so clients apply deltas in order and ignore duplicates. On reconnect, a client sends the last sequence it saw and receives what it missed. If it was away too long, it gets a snapshot plus later deltas. This is exactly a log consumer resuming from an offset.</li>
<li><strong>Slow clients</strong> get the latest state rather than every intermediate update. This conflation stops one slow phone from building an unbounded queue.</li>
<li><strong>Protocol</strong>: SSE suffices for one-way updates. It runs over plain HTTP and reconnects automatically, sending <code>Last-Event-ID</code>. Use WebSockets if clients also send messages, such as chat or predictions. Keep long polling as a fallback.</li></ul>
<p><strong>Ad-hoc historical stats</strong> should be computed on read. The query space is huge and most queries are rare. Precomputing them all would make every event update an unbounded number of results. Keep raw events in a columnar store or search index, and compute on demand. Cache popular queries: that is the middle of the spectrum.</p>
<p><strong>Freshness and hot keys</strong>: anything precomputed is only as fresh as its pipeline. Show an "as of" time when the push path lags. A final with 20 times the usual audience is a hot-key problem (Chapter 6). Spread its subscribers across many gateway nodes, possibly with a relay tree, instead of pinning a match to one node.</p>`,
      followups: [
        "How does a client that was offline for ten minutes catch up?",
        "SSE, WebSockets or long polling: which and why?",
        "One final has 20x more viewers than any other match: what breaks?",
      ],
      pitfalls: [
        "Millions of clients polling the database",
        "Precomputing every possible ad-hoc query",
        "No sequence numbers, so clients apply out-of-order deltas",
      ],
    },

    // ---- end-to-end-argument ----
    {
      id: "q03",
      q: "What's the end-to-end argument, applied to databases?",
      diff: "hard",
      section: "end-to-end-argument",
      a: `<p>The end-to-end argument (Saltzer, Reed and Clark, ACM TOCS, 1984) says this. When doing a function right depends on knowledge that only the applications at the endpoints have, the layers in between can't provide it on their own. They can offer partial versions, which are useful as performance optimizations but not sufficient for correctness. The paper's example is careful file transfer. Network checksums don't catch a disk error at the sender or a bug in the copy program, so the endpoints must verify the whole file.</p>
<p><strong>Applied to duplicate suppression</strong>, the book walks up the stack:</p>
<ul><li><strong>TCP</strong> discards retransmitted copies of the same bytes, but only within one connection. A client may time out, reconnect and resend. That produces data TCP has never seen.</li>
<li><strong>A database transaction</strong> is atomic per attempt. If the COMMIT succeeds and the reply is lost, the retry runs a second transfer of $11. That transfer is equally atomic.</li>
<li><strong>Two-phase commit</strong> makes the coordinator and participants agree, but the user's browser isn't a participant. A resubmitted form or a double-click is outside its scope.</li>
<li><strong>Broker exactly-once</strong> (Kafka transactions) covers read-process-write within Kafka. An email or an HTTP call to another service is outside it.</li></ul>
<p><strong>The end-to-end fix</strong>: the client generates a request ID once per logical operation and sends it on every retry. <em>In the same transaction</em> as the effect, the server inserts the ID into a table with a UNIQUE constraint. A duplicate violates the constraint and aborts, then gets the stored response. Pass the ID on to downstream side effects so they can deduplicate too.</p>
<p>The same reasoning covers checksums: end-to-end checks catch bugs that link-level CRCs can't. It also covers encryption. TLS protects the network path, but only end-to-end encryption protects against a compromised server. Lower-level guarantees remain valuable because they make failures rarer. Correctness still needs the endpoints.</p>`,
      followups: [
        "Where should the ID be generated?",
        "Does Kafka exactly-once make an email consumer idempotent?",
        "Why is a hash of the request body a risky idempotency key?",
      ],
      pitfalls: [
        "Saying exactly-once infrastructure is enough",
        "Generating the ID server-side per attempt",
        "Checking for the ID and applying the effect in separate transactions",
      ],
    },
    {
      id: "q-idempotent-payments-api",
      q: "Design a payments API so that a client retrying after a timeout never charges the customer twice.",
      diff: "hard",
      section: "end-to-end-argument",
      a: `<p><strong>Use one idempotency key for the logical payment, end to end.</strong> A timeout tells the client nothing about whether the charge happened, so retries are unavoidable. Only that shared ID can make them safe. TCP, HTTP keep-alive, database transactions and 2PC each deduplicate only within their own scope.</p>
<p><strong>Client</strong>: generate an idempotency key, a UUID, once per logical payment. Do this when the checkout is created and before the first attempt, for example. Send it on every retry using Stripe's <code>Idempotency-Key</code> header. Never generate it per attempt.</p>
<p><strong>Server</strong>, in one database transaction:</p>
<ol><li>Insert <code>(merchant_id, key, request_fingerprint, status = 'in_progress')</code> into an idempotency table with a UNIQUE constraint on <code>(merchant_id, key)</code>.</li>
<li>Create the payment record.</li>
<li>Commit. Once the outcome is known, store the final status code and response body with the key.</li></ol>
<p><strong>On a duplicate key</strong>, return the stored response if the original completed. If it is still in progress, return 409 or "retry later", or block on the row, rather than running it twice. If the fingerprint differs, reject it as a reused key. A concurrent second INSERT waits for the first transaction and then fails. Two duplicates can't both pass, unlike with check-then-insert.</p>
<p><strong>The external processor</strong>: the charge on the card network can't be inside your database transaction. Record the intent first. Call the processor with your own idempotency key or reference if it supports one, then record the result. The server may crash after charging but before recording. In that case, a recovery job looks the payment up at the processor by that reference. Reconcile settlement reports daily against your ledger.</p>
<p><strong>Lifetime and scope</strong>: keep keys for a bounded window. Stripe may remove keys once they are at least 24 hours old. Document that clients must not retry beyond the window. Scope keys per merchant or account so different clients can't collide.</p>`,
      followups: [
        "What happens if the server crashes after charging the card network but before recording the result?",
        "How long should keys be kept and what happens after expiry?",
        "How do you handle two concurrent requests with the same key?",
        "Where should the key be generated, client or API gateway?",
      ],
      pitfalls: [
        "Generating the key on the server for each attempt",
        "Checking for the key and inserting the payment in separate transactions (race)",
        "Assuming 'exactly-once' in the message broker makes the API idempotent",
        "Not storing the original response, so retries get a confusing error",
      ],
    },

    // ---- enforcing-constraints ----
    {
      id: "q04",
      q: "How can a stream system enforce uniqueness constraints without distributed transactions?",
      diff: "hard",
      section: "enforcing-constraints",
      a: `<p><strong>Route every claim for a value to one log partition, and decide sequentially.</strong> Rejecting the second of two concurrent claims needs a single decision point per value, which is consensus. Asynchronous multi-leader replication can't provide it: two leaders can each accept "alice". A log partition can, because all of its consumers see its messages in the same total order.</p>
<ol><li><strong>Normalize and route.</strong> Normalize the username's case and Unicode. Publish a claim event keyed by the normalized name, so all claims for one name land in the same partition.</li>
<li><strong>Decide sequentially.</strong> A single-threaded processor for that partition reads claims in log order. It checks its local state, the taken names in its partition. It emits <code>accepted</code> or <code>rejected</code> to an outcome topic, tagged with the claim's request ID. The first claim in log order wins.</li>
<li><strong>The client waits</strong> for the outcome event for its request ID before showing "Welcome". The event arrives via the API server that submitted the claim. The check is synchronous from the user's point of view, but there isn't a distributed transaction.</li>
<li><strong>Make the state durable.</strong> Checkpoint the taken-names state atomically with the input offset. Use Kafka Streams state stores with changelog topics and exactly-once enabled, or Flink checkpoints. A restart then neither forgets a name nor decides one differently.</li></ol>
<p>Scale comes from partitioning by the constrained value. Each partition runs serially, like actual serial execution (Chapter 7). The same pattern works for seats per event, stock per SKU and balance per account. An operation that touches two partitions, such as a transfer, needs a different approach. Split it into request-ID-tagged instructions and apply them idempotently, with no atomic commit.</p>
<p>For the consensus-store alternatives (Spanner, conditional writes, Cassandra lightweight transactions) see <a href="#/ch9/interview/q-unique-usernames">Chapter 9's username question</a>.</p>`,
      followups: [
        "How does the client learn the result?",
        "What about a transfer between two partitions? (see <a href=\"#/ch12/interview/q-transfer-across-shards\">the cross-shard transfer question</a>)",
        "What happens to in-flight claims when the processor crashes?",
      ],
      pitfalls: [
        "Check-then-insert against a replica",
        "Assuming partitions alone give transactions",
        "Thinking a CRDT set can enforce uniqueness (CRDTs merge, they can't reject)",
        "Telling the user \"welcome\" before the processor's decision arrives",
      ],
    },
    {
      id: "q-transfer-across-shards",
      q: "Accounts are sharded across many database partitions. Design money transfers between accounts on different shards without two-phase commit, and explain what users might observe.",
      diff: "hard",
      section: "enforcing-constraints",
      a: `<p>Follow the book's multi-partition recipe. One durable append is the commit point. Everything after it is deterministic and idempotent.</p>
<ol><li><strong>Submit</strong>: the client sends <em>transfer(r-91, A → B, $50)</em> with a unique request ID r-91, generated once per user intent.</li>
<li><strong>Validate to prevent overdrafts.</strong> A processor partitioned by payer account holds A's available balance and handles A's requests sequentially. It accepts r-91 only if A can cover it, and reserves the amount. Only accepted requests go on.</li>
<li><strong>Record</strong>: append the accepted request to a request log. This single append is the atomic commit point: once it is there, the transfer will happen.</li>
<li><strong>Split.</strong> A stream processor reads the request log and emits two instructions. It sends "debit A $50 (r-91)" to A's partition and "credit B $50 (r-91)" to B's. The split must be deterministic, with no clock reads and no random numbers, so a replay emits identical instructions.</li>
<li><strong>Apply.</strong> Each account processor consumes its partition in order. In one local transaction, it updates the balance and records r-91 in its applied-IDs table. If an instruction's ID is already there, drop that instruction.</li>
<li><strong>Recover.</strong> After a crash, processors resume from their checkpoints and re-emit or re-apply. Deduplication by r-91 makes that harmless.</li></ol>
<p><strong>Users can briefly see A debited before B is credited.</strong> The money is in flight. That is a timeliness lag. It can never become a permanent loss or duplication, which would be an integrity violation. Show a "pending" state honestly rather than claiming atomic visibility, which this design doesn't provide. 2PC hides the intermediate state behind locks, at the cost of coordination.</p>
<p><strong>Use double-entry bookkeeping for auditing and corrections.</strong> Every request ID must eventually have one debit and one matching credit. A periodic audit sums both sides per request ID and catches bugs that create or destroy money. Reverse mistakes with compensating transfers, never by editing history. If both accounts happen to be on the same shard, an ordinary local transaction is simpler.</p>`,
      followups: [
        "How do you prevent the payer from going negative with concurrent transfers?",
        "What does a user see if they check both balances during the transfer?",
        "How would you detect that money was created or destroyed by a bug?",
      ],
      pitfalls: [
        "Applying debit and credit without request IDs, so redelivery double-applies",
        "Non-deterministic splitter logic (reading the clock or a random number) so replay emits different instructions",
        "Claiming the intermediate state is never visible",
      ],
    },

    // ---- timeliness-and-integrity ----
    {
      id: "q05",
      q: "What's the tradeoff between timeliness and integrity, and how should you think about it?",
      diff: "medium",
      section: "timeliness-and-integrity",
      a: `<p>They are <strong>two different properties</strong>, not two ends of one dial. The framing in the question is slightly off.</p>
<ul><li><strong>Timeliness</strong>: users observe the system in an up-to-date state. A violation is a stale read, and it fixes itself if you wait and try again.</li>
<li><strong>Integrity</strong> means no corruption. Nothing is lost, duplicated, contradictory or invented. Every derived view is accurately derived from its source. A violation is permanent until someone detects and repairs it.</li></ul>
<p>Paraphrasing the book, a timeliness violation is eventual consistency. An integrity violation is perpetual inconsistency. Take its credit card example. A purchase from the last day that is not yet on your statement is normal. A statement balance that doesn't equal the sum of its transactions is a serious bug.</p>
<p><strong>Why the distinction matters now</strong>: ACID transactions bundle both through linearizable reads and atomic commit, so nobody had to separate them. Asynchronous dataflow decouples them. You get no timeliness guarantee unless you build one. For example, the client could wait until a consumer acknowledges its write. Integrity comes from effectively-once processing and request IDs end to end. It also needs deterministic derivations and immutable events you can reprocess.</p>
<p><strong>In most applications, integrity matters far more.</strong> Tolerate staleness, but never corruption. Pending items on a bank statement are fine. A balance that disagrees with its transactions is not. A dashboard a minute behind or a search index a second behind is fine. Some decisions need both properties before you acknowledge. Assigning a concert seat must be decided synchronously, at that seat's partition.</p>
<p>Elsewhere, consider <strong>loosely interpreted constraints</strong>. Accept the write and check afterwards. If the apology is cheaper than the coordination, apologize. Overbooking and back-orders are examples of this approach.</p>
<p>Make staleness visible where it matters, with labels such as "updated 40 s ago" or "pending". Monitor integrity with audits rather than assuming it.</p>`,
      followups: [
        "Give an example that needs both.",
        "How do you surface staleness to users?",
        "Which invariants in your system need coordination? (see <a href=\"#/ch12/interview/q-which-constraints-need-coordination\">the invariants question</a>)",
      ],
      pitfalls: [
        "Calling double-counting \"eventual consistency\"",
        "Describing them as one knob to tune between",
        "Buying linearizability everywhere for problems that are only about timeliness",
      ],
    },
    {
      id: "q-which-constraints-need-coordination",
      q: "Consider a ticketing and merchandise platform. Which invariants need synchronous coordination before you acknowledge the user? Which can you check afterwards, then apologize if needed? The invariants are: (a) unique usernames, (b) an assigned concert seat is sold once, (c) T-shirt stock never below zero, (d) a prepaid wallet never below zero, (e) every order references an existing customer, and (f) an order's total equals the sum of its items.",
      diff: "hard",
      section: "timeliness-and-integrity",
      a: `<p><strong>Ask three questions about each invariant.</strong> What does a user see if it is briefly violated? What does the apology cost? Does merging concurrent valid operations always preserve it? Bailis et al. call that last property invariant confluence. Coordinate only when the answers are "something bad", "a lot" and "no".</p>
<ul><li><strong>(a) Unique usernames</strong> are not invariant-confluent. Two concurrent claims are each valid alone but invalid together. Use one decision point per normalized name: partition by name, with a single-threaded log consumer or a consensus-backed conditional write. Alternatively, accept the claims and ask one user to rename later. Most products coordinate because taking a name back is awkward. The cost is small: one partition per name.</li>
<li><strong>(b) Assigned concert seat</strong>: two people turning up for one seat is expensive and public. Coordinate per seat or per event partition. Use a conditional write or a single-threaded allocator, perhaps with a short hold. Scope the coordination to that partition, with no global lock.</li>
<li><strong>(c) T-shirt stock ≥ 0</strong> is a loose constraint. Retailers oversell and back-order or refund anyway, because stock gets damaged or miscounted. Accept orders and reconcile asynchronously. Apologize and refund when needed.</li>
<li><strong>(d) Prepaid wallet ≥ 0</strong>: concurrent withdrawals are not confluent, and the money is real. Validate in the payer's partition before accepting the request, following the book's transfer recipe. Coordinate within one partition, never with cross-partition 2PC.</li>
<li><strong>(e) Order references an existing customer</strong>: inserts are coordination-free as long as customers aren't deleted concurrently. Deletes need ordering. Process them in the same partition as the customer's orders, or soft-delete.</li>
<li><strong>(f) Order total = sum of items</strong>: derive the total deterministically from a single order event. It then holds with no coordination at all.</li></ul>
<p><strong>Across all of them, integrity is non-negotiable.</strong> Use request IDs end to end, deterministic derivations and idempotent consumers. Audit stock movements and wallet ledgers. A saga (Chapter 9) is the multi-service form of "act, then compensate". It gives up isolation exactly where an apology is acceptable.</p>`,
      followups: [
        "What is the latency and availability cost of coordinating (b) across regions?",
        "How would you implement the apology for (c)?",
        "Which of these would you monitor with an audit job, and how?",
      ],
      pitfalls: [
        "Coordinating everything with global locks or 2PC",
        "Coordinating nothing and calling a double-sold seat 'eventual consistency'",
        "Confusing timeliness (a stale stock count) with integrity (a lost order)",
      ],
    },
    {
      id: "q-read-your-writes-derived-views",
      q: "A user edits their profile and immediately searches for it, but the search index (fed from the database through CDC and Kafka) hasn't caught up, so the edit seems lost. How do you give users read-your-writes without making every write synchronous?",
      diff: "medium",
      section: "timeliness-and-integrity",
      a: `<p><strong>This is a timeliness problem, not an integrity problem.</strong> The index will converge. The user simply read it before the pipeline applied their write. Asynchronous derived views give no read-your-writes across stores by default. Buy it only for the reads that need it, and only for the user who wrote.</p>
<ol><li><strong>Read your own data from the system of record.</strong> Pages showing the user's own profile or recent orders can read from the database. Do this at least for a short window after a write. It is simple and cheap, but it can't answer a query that only the index can handle, such as full-text search.</li>
<li><strong>Use position tokens.</strong> A write returns its change-stream position, and the next read carries the token. Use the commit's LSN: Debezium copies the source LSN into every change event. If the service appends to Kafka itself, use the offset the broker returned. The indexer records the last position it applied. The read path waits briefly until that passes the token, falling back to the source on timeout. This makes the book's remedy precise: the client waits for the consumer. It is the same trick as read-your-writes on lagging replicas (<a href="#/ch5/interview/q03">Chapter 5</a>).</li>
<li><strong>Wait on the write instead.</strong> The write API returns only after the indexer reports that it has applied the change. Indexing with Elasticsearch's <code>refresh=wait_for</code> makes "applied" also mean "searchable". This slows that write and ties it to the pipeline's health. Use a timeout and show "saving…" rather than failing.</li>
<li><strong>Patch the client.</strong> The app merges its own pending writes into what it displays until the server view confirms them. This optimistic update improves the experience, but it fixes only the device that made the change.</li></ol>
<p><strong>Across devices</strong>, a token held by one browser doesn't help the user's phone. Store each user's latest write position on the server, and let any device's read wait for it. Other users still see the change eventually, which is usually fine. Track consumer lag as an SLO. Every one of these techniques gets slower when the pipeline falls behind.</p>
<p>Don't also write to the index from the request handler to make it "fresh". That dual write brings back the ordering and partial-failure problems the log was there to remove.</p>`,
      followups: [
        "How does the read path know how far the indexer has got?",
        "What should a read do if the indexer is minutes behind?",
        "Does any of this give read-your-writes to other users?",
      ],
      pitfalls: [
        "Dual-writing to the index from the request handler",
        "Making every write wait for every derived view",
        "Treating lag as data loss and adding retries",
        "Forgetting reads from the user's other devices",
      ],
    },

    // ---- trust-but-verify ----
    {
      id: "q06",
      q: "Why does Kleppmann argue for auditability / 'trust but verify'?",
      diff: "medium",
      section: "trust-but-verify",
      a: `<p><strong>Every guarantee rests on assumptions, so you need independent checks.</strong> The system model says fsync'd data survives, memory and CPUs compute correctly, and the database enforces its constraints. It also assumes our code is right. These assumptions are usually true, so it is tempting to treat them as always true. At scale, they aren't:</p>
<ul><li><strong>Hardware</strong>: bits flip in memory and on disk. Rowhammer showed that repeatedly accessing DRAM rows can flip bits in neighbouring rows (Kim et al., 2014). In 2021, Google and Meta reported CPUs that silently compute wrong results.</li>
<li><strong>Databases</strong>: mature systems have shipped bugs in uniqueness constraints and isolation levels. Jepsen's 2020 analysis found that PostgreSQL 12.3's SERIALIZABLE level allowed G2-item anomalies. This was fixed in 12.4.</li>
<li><strong>Application code</strong> is far less tested than databases. It often uses foreign keys and unique constraints incorrectly or not at all.</li></ul>
<p>Silent corruption spreads into replicas, derived views and backups. GitLab's 2017 incident is the standard warning. The primary's data was accidentally deleted. None of its five backup and replication mechanisms turned out to be working as assumed.</p>
<p><strong>What to do</strong>:</p>
<ul><li><strong>Read back and restore-test.</strong> To know data is still there, read it. To know backups work, restore them regularly. HDFS and S3 already scrub replicas in the background.</li>
<li><strong>Reconcile end to end.</strong> Compare derived stores with their source using counts, sums and per-range hashes. Recompute samples from raw events with independent code. Alert on invariants such as debits = credits.</li>
<li><strong>Design for auditability.</strong> Immutable input events and deterministic derivations let you rerun a computation. You can explain any value and repair it by reprocessing.</li>
<li><strong>Add tamper evidence where trust is low.</strong> Merkle trees and hash chains, as in Certificate Transparency, prove a log was only ever appended to.</li></ul>
<p>Like tests, these checks reduce fear of change. They turn silent wrongness into a known discrepancy you can investigate.</p>`,
      followups: [
        "How would you compare a huge table cheaply? (see <a href=\"#/ch12/interview/q-detect-silent-divergence\">the silent-divergence question</a>)",
        "Why isn't a database with serializable transactions enough?",
        "How would you make an audit log tamper-evident? (see <a href=\"#/ch12/interview/q-tamper-evident-audit-log\">the audit-log question</a>)",
      ],
      pitfalls: [
        "Monitoring error rates as proof of correctness",
        "Assuming mature databases and hardware never violate their guarantees",
        "Having backups that have never been restored",
      ],
    },
    {
      id: "q-detect-silent-divergence",
      q: "How would you detect that a derived store (a search index, a warehouse table) has silently diverged from its source of truth?",
      diff: "medium",
      section: "trust-but-verify",
      a: `<p>Separate two signals first. <strong>Lag</strong> is a timeliness signal: how far behind is the derived store? <strong>Mismatch</strong> is an integrity signal: is the data there correct? Pipeline dashboards cover lag. You have to build mismatch detection yourself.</p>
<ul><li><strong>Aggregate reconciliation</strong>: on a schedule, compare counts and sums between source and derived store. Compare per partition or time bucket, such as per day or per key range. Compare only up to a watermark both sides have passed, so lag doesn't look like a mismatch.</li>
<li><strong>Use hash comparison to localize the problem.</strong> Compute digests per key range on both sides. Drill into only the ranges whose hashes differ, Merkle-tree style, as Cassandra's anti-entropy repair does. Comparing a 2 TB table then means moving kilobytes of hashes, not terabytes of rows.</li>
<li><strong>Independently recompute samples.</strong> Pick random records and recompute them from raw events with separately written code. Diff the results. This catches logic bugs that a shared code path would reproduce on both sides.</li>
<li><strong>Monitor invariants</strong>: debits = credits, no negative inventory, and every warehouse order has a source row.</li>
<li><strong>Test restores</strong> for backups, on a schedule.</li></ul>
<p><strong>Make verification possible by design.</strong> Keep immutable raw events and make derivations deterministic. Version outputs, and make sure you can reprocess a range.</p>
<p><strong>When you find a mismatch, stop the damage.</strong> Pause the faulty consumer or route reads to the source. Find the cause through provenance: which events and which code version produced it? Reprocess the affected range into a new version, and verify again.</p>
<p><strong>Frequency</strong> follows cost and risk. Run cheap counts hourly or per batch, and hash comparisons daily. Run full recomputation weekly or before major changes. GitLab's 2017 data loss shows what happens when nobody checks that safety mechanisms actually work.</p>`,
      followups: [
        "How do you compare a 2 TB table cheaply?",
        "What do you do when a mismatch is found?",
        "How often should these checks run?",
      ],
      pitfalls: [
        "Relying on error-free job logs as evidence of correctness",
        "Only checking row counts (misses wrong values)",
        "No path to repair once divergence is found",
      ],
    },
    {
      id: "q-tamper-evident-audit-log",
      q: "Design an append-only audit log for a payments platform that auditors can trust, even against an engineer with write access to its database. How would anyone detect that an entry was changed or removed?",
      diff: "hard",
      section: "trust-but-verify",
      a: `<p><strong>Start from the threat.</strong> Permissions or triggers can enforce "append-only" against honest mistakes. They can't stop an insider or attacker who has access to the database or its storage. That person can rewrite rows and recompute anything stored beside them. The realistic goal is to make tampering <strong>detectable by someone who doesn't have to trust the operator</strong>, not to make it impossible. These are the book's cryptographic tools for auditable systems.</p>
<ol><li><strong>Chain the entries.</strong> Each entry is an immutable event appended in one total order. It records who, what, when, and the request ID of the money movement. Store the hash of the previous entry in each entry to make a hash chain. Or build a Merkle tree over the entries, as Certificate Transparency does. Changing, inserting or deleting any entry changes every later hash, or the root.</li>
<li><strong>Get the latest hash out of the attacker's reach.</strong> A chain alone fails against someone who recomputes it from the edited entry onward. Sign the current root, the "tree head", with a key held in a hardware security module (HSM) or a separate signing service. Publish it regularly where the operator can't rewrite it. Send it to the auditors or an independent witness, or use write-once storage such as S3 Object Lock in compliance mode. A rewritten log now contradicts roots that other people already hold.</li>
<li><strong>Prove, don't just assert.</strong> With a Merkle tree, an auditor uses an inclusion proof to check that an entry is included. This takes about log&#8322; n hashes: 20 for a million entries. A consistency proof between two tree sizes checks that today's log extends yesterday's unchanged. Quietly truncating the tail or forking history becomes detectable. Google's open-source Trillian implements such verifiable logs and underpins many Certificate Transparency logs.</li>
<li><strong>Verify continuously.</strong> A scheduled job runs under different credentials from the writers. It recomputes hashes from the stored entries and compares them with the published roots. It also reconciles the audit log against the ledger it describes: every money movement has exactly one entry with its request ID. Test the alarm by tampering with an entry in staging.</li></ol>
<p><strong>Privacy and retention</strong>: you can't delete from a chain without breaking it. Keep personal data out of entries by storing reference IDs. Alternatively, encrypt it with per-user keys and let the tree commit to the ciphertext. Deleting a key, called crypto-shredding, then erases the content while every proof still verifies.</p>
<p><strong>There are limits.</strong> This proves the log hasn't changed since it was written, not that what was written was true. The write path still needs end-to-end checks. A blockchain adds nothing here. With one operator and a few auditors, signed and published roots give the same tamper evidence without Byzantine-fault-tolerant consensus (Chapter 8).</p>`,
      followups: [
        "How would an auditor notice that the last 100 entries were deleted?",
        "Why isn't revoking UPDATE and DELETE permissions enough?",
        "How do you honour an erasure request for data in the log?",
        "When would a blockchain actually be justified?",
      ],
      pitfalls: [
        "Relying on database permissions or triggers alone",
        "Keeping the only copy of the latest hash next to the log it protects",
        "Putting personal data directly into immutable entries",
        "Reaching for a blockchain by reflex",
      ],
    },

    // ---- predictive-analytics ----
    {
      id: "q07",
      q: "What ethical concerns does Kleppmann raise about data systems?",
      diff: "medium",
      section: "predictive-analytics",
      a: `<p>The book's ethics discussion has two halves: decisions made about people, and data collected about them.</p>
<p><strong>Predictive analytics</strong>:</p>
<ul><li><strong>Bias</strong>: models extrapolate the past. If past decisions were discriminatory, the model codifies them. Dropping protected attributes doesn't help while proxies remain. A postal code or IP address can predict race.</li>
<li><strong>The "algorithmic prison"</strong>: organizations err on the side of caution because a wrong "yes" is visible and a wrong "no" isn't. Companies also share models and data. One flag can then exclude a person from jobs, travel, insurance, housing and credit, with no recourse.</li>
<li><strong>Accountability</strong>: who answers for an algorithm's mistake? How can a person see, contest and correct the data behind it? A prediction can be right on average and wrong about an individual.</li>
<li><strong>Feedback loops and selective labels</strong>: decisions shape the next training data, as in the credit-score-in-hiring spiral. Denied applicants never produce outcomes, so the data can't show the model was wrong. Recommendation echo chambers work the same way.</li></ul>
<p><strong>Privacy and tracking</strong> (the privacy section):</p>
<ul><li>Behavioural data is collected as a side effect, and advertisers become the customer. The book's "replace data with surveillance" thought experiment shows how that sounds.</li>
<li>Privacy is the freedom to choose what to reveal to whom. Tracking moves that choice to the company. Consent is rarely meaningful when policies are opaque and there is no real alternative.</li>
<li>"Anonymized" data re-identifies people. Netflix Prize ratings were matched to IMDb reviews, and AOL's search logs identified user No. 4417749.</li>
<li>Data is a liability: it leaks, gets sold, or is demanded by a future government. The 1995 EU Data Protection Directive already required purpose limitation and data that is "not excessive". GDPR, applicable since 2018, later codified minimization and erasure.</li></ul>
<p><strong>The engineering response</strong> is to measure error rates by group and keep exploration slices for counterfactual evidence. Provide explanations and an appeal path. Collect less, purge on schedule, and make deletion reach every derived view. The book's closing message is that engineers share responsibility for the consequences of what they build.</p>`,
      followups: [
        "How would you implement right to erasure in a log-based system?",
        "How do you audit a model for bias?",
      ],
      pitfalls: [
        "Assuming removing protected attributes removes bias",
        "Treating anonymization as solved by dropping names",
        "Treating ethics as someone else's job (legal, product) rather than an engineering concern",
      ],
    },
    {
      id: "q-model-feedback-loop",
      q: "Your company's fraud model blocks transactions it scores as risky, and it is retrained monthly on outcomes. What could go wrong, and how would you evaluate and design it responsibly?",
      diff: "hard",
      section: "predictive-analytics",
      a: `<p><strong>What goes wrong</strong>:</p>
<ul><li><strong>Selective labels</strong>: blocked transactions never produce an outcome, so retraining only sees what the model allowed. If it wrongly blocks a segment, nothing in the data will ever say so.</li>
<li><strong>Feedback loop</strong>: each month's model learns from the consequences of last month's decisions. An early bias against customers from certain countries or postal codes gets entrenched instead of corrected. Those attributes can be proxies for protected traits. Fraudsters also adapt, so the data shifts under you.</li>
<li><strong>Asymmetric visibility</strong>: fraud losses are measured. False positives mostly aren't: legitimate customers are declined and then leave.</li></ul>
<p><strong>Evaluate and design responsibly</strong>:</p>
<ol><li><strong>Use exploration or a holdout.</strong> Send a small random slice of would-be blocks to step-up verification or manual review instead of a hard block. Alternatively, allow some low-value ones. This gives you counterfactual labels: evidence about what would have happened. Its cost is a budgeted fraud loss, and the risk team should own that budget explicitly.</li>
<li><strong>Log scores, features and decisions.</strong> You can then evaluate a new model offline against what actually happened. This is counterfactual, or off-policy, evaluation.</li>
<li><strong>Measure by segment</strong>: false positive rate, false negative rate, block rate and complaint rate per country, region and other relevant groups. Don't look only at overall precision.</li>
<li><strong>Audit features for proxies</strong>, and test for disparate impact. Removing protected attributes isn't enough.</li>
<li><strong>Provide recourse</strong>: explanations, a fast appeal path and human review for high-impact decisions. In the EU, GDPR Article 22 restricts solely automated decisions with significant effects.</li>
<li><strong>Monitor drift</strong>, and document the model's data sources, intended use and known limits.</li></ol>
<p><strong>This needs a policy decision.</strong> Base rates can differ between groups. In that case, a score can't be calibrated within each group and also have equal false positive and false negative rates across them (Kleinberg et al. 2016; Chouldechova 2017). You must choose which fairness criterion to meet. That is a value judgment for the business, legal and affected stakeholders, not something the model can optimize away.</p>`,
      followups: [
        "How big should the exploration slice be and who pays for it?",
        "What metrics would you report by customer segment?",
        "What legal requirements apply in the EU?",
      ],
      pitfalls: [
        "Evaluating only on approved/allowed transactions",
        "Assuming removing protected attributes removes bias",
        "Treating fairness as a single metric to optimize",
      ],
    },

    // ---- privacy-and-tracking ----
    {
      id: "q-anonymized-data-release",
      q: "Your team wants to share an 'anonymized' dataset of user trips with researchers: names removed, user IDs hashed. What could go wrong, and what would you do instead?",
      diff: "medium",
      section: "privacy-and-tracking",
      a: `<p><strong>Removing names and hashing IDs is pseudonymization, not anonymization.</strong> Hashed IDs are stable, so the same person stays linkable across rows and releases. Unsalted hashes of IDs, emails or phone numbers can be brute-forced. A secret key stops brute-forcing, but not linking. GDPR still treats pseudonymized data as personal data.</p>
<ul><li><strong>Quasi-identifiers</strong> are combinations of ordinary fields that single people out when joined with other data. ZIP code, birth date and sex identify most Americans (Sweeney).</li>
<li><strong>Sparse, high-dimensional data is a fingerprint.</strong> Netflix Prize ratings were matched to public IMDb reviews. In a mobile-phone dataset, four spatio-temporal points uniquely identified 95% of 1.5 million people (de Montjoye et al., 2013). Trip data is exactly this kind of data. Where trips begin and end reveals a home and a workplace. That pair alone often singles out one person.</li>
<li><strong>Behaviour logs</strong>: AOL's 2006 release let <em>The New York Times</em> identify user No. 4417749 from her searches.</li>
<li><strong>Even aggregates leak.</strong> Strava's 2018 heatmap revealed military bases. One person's trips also reveal other people: who travels with them and who lives at an address.</li></ul>
<p><strong>What to do instead</strong>:</p>
<ol><li>Ask whether researchers need row-level data at all. Often aggregates or an audited query interface are enough. With that interface, researchers submit approved queries and you return results.</li>
<li>Minimize fields. Coarsen time and location: use hours instead of seconds, and districts or grid cells instead of GPS points. Drop rare trips. Enforce minimum group sizes in any aggregate.</li>
<li>Use <strong>differential privacy</strong> for released statistics. It adds calibrated noise, with a provable bound on what any one person's data can reveal. This costs accuracy. It also uses a privacy budget that limits how many queries can be answered. The US Census Bureau used it for 2020 Census data products.</li>
<li>Add contracts, access control and short retention. Check the release against the purpose and consent users actually gave. Plan how deletion requests reach shared copies.</li></ol>
<p>And ask the book's question: would this release still be acceptable under a different future government?</p>`,
      followups: [
        "Is hashing user IDs with a secret salt enough?",
        "What does differential privacy cost the researchers?",
        "How would you handle a deletion request after the data was shared?",
      ],
      pitfalls: [
        "Equating hashed IDs with anonymous data",
        "Assuming aggregates are always safe",
        "Ignoring that the data is about people who never agreed to research use",
      ],
    },
  ],
});
