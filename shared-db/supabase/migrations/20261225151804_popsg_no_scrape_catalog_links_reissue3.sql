-- derived-from: none
-- Re-issue of 20261225151500, 20261225151603 and 20261225151704 (all retired, never applied).
-- 151704 hit the 2-minute production statement timeout: it re-scanned every PopSG file row with
-- per-row normalization. This version aggregates the folder triples once. Earlier notes: 151500 had a
-- temp-table syntax error; 151603 counted only property-folder keys in its resolution
-- self-check although the map also keys DC guide folders. This version counts both, joins
-- WWE properties by source id (the guide and submission captures differ) and dedupes
-- licensor aliases by normalized form.
-- Issue popcre/shared-db#7216 (claim), for u2giants/popdam3#1505 (PopSG guided re-tag).
-- No-scrape catalog links. DATA ONLY into existing tables; no shape change.
--
-- NO LICENSED VALUES ARE IN THIS FILE. Every folder, label and licensor name is read
-- inside the database and matched by an md5 key:
--   md5(<core.licensor.code> || '|' || core.normalize_popsg_property_observation(<label>))
-- The private mapping that produced the keys (folder/label -> core.property.code, with a
-- disposition) is kept outside this public repository.
--
-- What it writes (all insert-only and idempotent; a rerun inserts nothing):
--  1. core.licensor_alias: PopSG top-level licensor names that resolve to an active MG05
--     licensor and do not already normalize to any licensor name or code. Names that
--     collide with a retired title-case duplicate licensor are left alone (the shadow
--     trigger forbids them, and core.licensor is MG05-owned, so it is not edited here).
--  2. dam.popsg_property_resolution: one ACTIVE decision per mapped PopSG property folder
--     (exact_existing / alias_existing / classics_cp / non_property).
--  3. core.property_alias: cross-app aliases for mapped folder names and portal property
--     labels that do not already normalize to the target's own name or code.
--  4. core.style_guide: one row per PopSG (licensor, property folder, guide folder) and one
--     per landed portal guide (NBCU, Paramount collections, Sesame, Peanuts, WWE, Sega,
--     WildBrain). Code = '<source>:<source key>'.
--  5. core.property_style_guide_source_edge (+ canonical core.property_style_guide for
--     direct portal assertions only): NBCU guide->property metadata and Paramount
--     property->collection pairs are direct; PopSG folder placement, WWE and Sega rules
--     are inferred. core.style_guide.property_id is set when exactly one property holds.
-- Never fuzzy: a label reaches a property only through the keyed map or an exact
-- normalized name equality inside the same licensor.
--
-- Approval: owner ruling 2026-09-28 (AI performs every manual step; never ask a human to
-- approve). Rows name this migration as approver.

do $catalog$
declare
  v_actor  constant text := 'shared-db migration 20261225151804';
  v_issue  constant text := 'popcre/shared-db#7216';
  v_batch  constant text := 'shared-db-7216-popsg-folders';
  v_sha    text;
  v_n      integer;
  v_popsg  bigint;
  v_hit    integer;
  v_total  integer;
begin
  create temporary table pg_temp.m (scope text, lic text, k text, pcode text, kind text) on commit drop;
  insert into pg_temp.m values
    ('nbcu','NB','00958d5de21fa6da79cf9934febce197','KP','link_only'),
    ('nbcu','NB','0b7f12396539c322f16b7a8e7e275bf6','GD','link_only'),
    ('nbcu','NB','0d3806df346dd66ee4c1e0f505596c5c','MY','alias'),
    ('nbcu','NB','0ef2c5a1c3c6a562fff8b354e7d82bc9','JW','alias'),
    ('nbcu','NB','1ad5d1cd2ef2063600d95d9b66aae505','JD','link_only'),
    ('nbcu','NB','1c8229c78555d49cb4807decb495233c','DZ','alias'),
    ('nbcu','NB','1df558d725f24c28c94b3ae59f6b56bd','HN','alias'),
    ('nbcu','NB','1f89b4b8613f753947c61c423e71623b','FX','alias'),
    ('nbcu','NB','26cc8f6917cbda7f2ce8ffc49a95347c','G5','link_only'),
    ('nbcu','NB','2798a82eef45e9a683b5f8a5b7807c3b','BK','alias'),
    ('nbcu','NB','2973d3f88f8817b6cd91956d903ea661','GD','link_only'),
    ('nbcu','NB','2e7eeb60474abeeb21a9404abac4118c','TR','alias'),
    ('nbcu','NB','34f249548429299c896977c657b3f170','BTF','alias'),
    ('nbcu','NB','3bfcea8f36369c4d87301dc5b1f994e1','TR','exact'),
    ('nbcu','NB','3ff945bad7703e5af2df3d1991e99abe','JR','alias'),
    ('nbcu','NB','434b8025b48dd696acf26c36a65ed92b','G5','alias'),
    ('nbcu','NB','49604949a62191620e919a5219048978','W1','alias'),
    ('nbcu','NB','522d891c3df8d562904017ca92b4c11b','ET','alias'),
    ('nbcu','NB','5448b76f577ce7acaf679999a2098f7c','JD','alias'),
    ('nbcu','NB','5c85ec7f25fec88e91364b33c658dd1a','JD','alias'),
    ('nbcu','NB','676ef7bd60d6a32f8680e5a66d509bc6','SZ','alias'),
    ('nbcu','NB','684c58d83c2ca817bfb146354b4b4dd1','MY','exact'),
    ('nbcu','NB','6b44c519e61dac21728e7099ac7b3182','SH','alias'),
    ('nbcu','NB','7bc7cbcf0a7107d4937fba0b23255c9d','KP','alias'),
    ('nbcu','NB','7ebd756353b997322b6c5ca6cf57378b','WA','alias'),
    ('nbcu','NB','84aa649a8add343e5f8955f9c98083aa','HD','alias'),
    ('nbcu','NB','85453f556a0006bb56454dfed0498b3c','TR','alias'),
    ('nbcu','NB','8924ccb2aad825cbb5caca8419448985','SF','exact'),
    ('nbcu','NB','8ee0f8bba34d7f95774c9b2903201b8e','55','alias'),
    ('nbcu','NB','8f8105755c523ff7fffe5f8072d123f1','SH','link_only'),
    ('nbcu','NB','98b446409cad623c262722c412db79eb','HD','exact'),
    ('nbcu','NB','9e4827df27f244fae2282b4e3f7edb73','MN','alias'),
    ('nbcu','NB','a18df3b4fd67965e234e5222209fbde5','HG','alias'),
    ('nbcu','NB','a242a527ccef4de9de55b180583c8d5a','W2','alias'),
    ('nbcu','NB','ad54757968d248649f7540e5cec95261','CK','alias'),
    ('nbcu','NB','cd0c982348d4302cb060c6540b1cc574','ET','link_only'),
    ('nbcu','NB','d6d4749e6704e6bdac252cdb22cf4578','WA','alias'),
    ('nbcu','NB','e6da3f158435f71f6a588fc0f5b7e1ff','GD','alias'),
    ('nbcu','NB','e743b502f6a2f623881fa501f80c3545','JR','link_only'),
    ('nbcu','NB','eee0f69b45e30eab3fb60f7e80854e48','FC','alias'),
    ('nbcu','NB','f1bd4963303dba03688160069d97e4b9','FF','alias'),
    ('nbcu','NB','f27286c1133eb7af53b98fc629167c81','MYF','alias'),
    ('nbcu','NB','f4dc915f821867ab84d842714ed8d329','HDL','exact'),
    ('nbcu','NB','f767cc5efe4746bbf5b0b8e638f36d81','CG','exact'),
    ('nbcu','NB','f76816623519d456d9a919c54dca0b5e','HDL','alias'),
    ('pmt','VM','0762b84a101d41039d7ed215e846fec0','CU','exact'),
    ('pmt','VM','13488333116a229cd2c2443f0467cf34','AT','alias'),
    ('pmt','VM','146833a00e5608bff022a7e799fa3242','HDS','exact'),
    ('pmt','VM','1e1bdf199562d026bbcb8f0ea774e525','YS','exact'),
    ('pmt','VM','4d5c1ba04a8eef6f406a7ec3a0d4b2c0','ZM','exact'),
    ('pmt','VM','531fa5ced07c1672e8ba2e84cd457f6b','MGM','exact'),
    ('pmt','VM','58050379ac2462916eb0904795c844d1','EP','exact'),
    ('pmt','VM','6d2f0f3f052cad42634d5dd0f253e2b2','GE','alias'),
    ('pmt','VM','72c6fc1e2cfdc363015b8559fb93e7b3','CHR','exact'),
    ('pmt','VM','7ae0519218f3f04579f9ddd0d0aeb3fc','NT','alias'),
    ('pmt','VM','8e659f2f1b7bbd1e08d4c4e18755f2e8','GE1','alias'),
    ('pmt','VM','8eac394018e96f9e588afcf40193caca','SB','exact'),
    ('pmt','VM','8eb825a17320cbe489883e79b3a37ba3','TZ3','alias'),
    ('pmt','VM','946bc1f9ed3410a5205e4029dc0f3a90','90','alias'),
    ('pmt','VM','a05a1ac226d3e5c4f35a893b11885fe0','TU','exact'),
    ('pmt','VM','a58b1438bb9398e0e81b44f7ae2cdc6a','GE1','alias'),
    ('pmt','VM','ae8319e396b1955a95dff67c1964eedb','TNT','alias'),
    ('pmt','VM','c20835be833e48c0336c20ed7f586dc9','GRE','exact'),
    ('pmt','VM','c61cab10a34c9ca3633a179edd5b886c','MG1','exact'),
    ('pmt','VM','e8b37dfdf237ef2c035ecbdfa09fd376','GH','exact'),
    ('pmt','VM','f662b7143c30a1bdb870515898cde3d4','BH','alias'),
    ('popsg','1P','1bc3342768e86314c072cac04db12b7d',null,'non_property'),
    ('popsg','1P','438b4865738ee013afb26c54a87d573c',null,'non_property'),
    ('popsg','AA','8a7a81b63fa8aa4f002db1dfe4f0d7d3','SSE','exact'),
    ('popsg','AA','ff468897cd8ff8800a770de08701c656','WG','alias'),
    ('popsg','CC','7ba0903d5dc16167f7e78e93254790fb','CDC','exact'),
    ('popsg','DAB','5bad164b2cccb53471369f45b11211a5','DMB','alias'),
    ('popsg','DAB','62082e5c10641ca3cd97b17b4aefced0','DBU','alias'),
    ('popsg','DAB','ec4335716a7f8715b51a14e402451d35','DMU','alias'),
    ('popsg','DAB','f996f1dfacceea2fbb12dea8e97478a7','DBD','alias'),
    ('popsg','DCV','74f624df2c4fba29917b8bc36b36a135','DCA','alias'),
    ('popsg','DFD','438f7bdfc559faf908c9fcf8b6e72be6','DMG','alias'),
    ('popsg','DFD','8b99e276ca52b907889517d49a120c6a','DFD','alias'),
    ('popsg','DFD','94b30cc3ca4c2663aa0fbba14d27c45d','DBR','alias'),
    ('popsg','DGM','750ac89c9bd4f2e9e0ff20451a72cb82','DFB','alias'),
    ('popsg','DGM','8ac079d9a3141eed571ee8b9dab8901f','DET','alias'),
    ('popsg','DMC','698bacd7a30555198d50af6663f6017f','DMT','alias'),
    ('popsg','DMC','d34e8d0ba6797ecf44725f753ce2d1b3','DPB','alias'),
    ('popsg','DMC','d642f704dcb406803ab61d6ed4b1c76d','DCR','alias'),
    ('popsg','DMC','dddb05f0a88140534b97ae39f73c4fad','DHM','alias'),
    ('popsg','DY','05798f5bee528e15e54c1b73ca05e25c','DVN','exact'),
    ('popsg','DY','1939c52b94fd845a2955c0dddfa54775',null,'non_property'),
    ('popsg','DY','29240b55ee1276ce1d91c3343384b8c5','AW','exact'),
    ('popsg','DY','292a5ec69478e7b9094a202c61f73d59','HE','exact'),
    ('popsg','DY','2ecb692d045afb19716dbee2006367ea','MU','exact'),
    ('popsg','DY','35a2a39d181bc4b98e59579a084df242','NX','alias'),
    ('popsg','DY','393e95c0b94811c67e274e22cd2df2c6','PC','exact'),
    ('popsg','DY','3972f91ae1846e3c74965d594c803f11','PX','alias'),
    ('popsg','DY','513f15d6a76ef54738f7ffe0b5beb6e7','F3','alias'),
    ('popsg','DY','515def369c0b5d6696f88ecffd2fae20','AD','exact'),
    ('popsg','DY','52471011090405e09f34373ad9ad60a2','MMF','alias'),
    ('popsg','DY','5bad1757d345c925a0091ab129d45068',null,'non_property'),
    ('popsg','DY','7ac2f9eb56ae26010ab561176eda6ac2','TY','alias'),
    ('popsg','DY','820caa8a56512ff609ae3f0fd64c602b','TS','exact'),
    ('popsg','DY','8ab2bd80b5ffeae168b0b7217327550e',null,'non_property'),
    ('popsg','DY','94d67be363ea64202eb7bc8680a2d8db',null,'non_property'),
    ('popsg','DY','b3935a0e0d378da38b9cda2968513022','HPS','exact'),
    ('popsg','DY','ce37b4adc6c07b4d210ddc103df4c68e','PA','exact'),
    ('popsg','DY','d2a2d6a68e587539c1a18d149ccac662','CAR','exact'),
    ('popsg','DY','d2f85c9bd272be3d668925418aa5532c','LS','alias'),
    ('popsg','DY','d76c86d5ea8dc2a684eac178274e3b28','PN','alias'),
    ('popsg','DY','d79a021d72c658d05807901f28a9f95e','WP','exact'),
    ('popsg','DY','e4a0c7715a03a18da7f7b97f46a54dd5','FZ','exact'),
    ('popsg','DY','e698960b3f974a66020a307c20caf9dc',null,'non_property'),
    ('popsg','DY','eb97e2c0c4135f57ca7646fc2069fc6c',null,'non_property'),
    ('popsg','DY','f1b4ed90f92406904a486c5bc8b0de98','F2','exact'),
    ('popsg','DY','fe03197eb5869b6e5afbe563e6a33d0d','CP','classics_cp'),
    ('popsg','MV','27ababe51bca6eee63477c0895cf07fc',null,'non_property'),
    ('popsg','MV','2b4db20bb4b8062b792bd13d28573d7c',null,'non_property'),
    ('popsg','MV','305e2e884b645777aac5c1ce8e3c421e',null,'non_property'),
    ('popsg','MV','42813ebfbc797981864779141b78de01',null,'non_property'),
    ('popsg','MV','858d7a238499d060f21fd7d073b44bc5','AV','exact'),
    ('popsg','MV','b20dca7c29756976d44a584131baa56b',null,'non_property'),
    ('popsg','MV','ce3ae1c0ad8da305ed16ea1818b3e22d','SP','exact'),
    ('popsg','MV','e73c410304a37349f39f661e8d08b938',null,'non_property'),
    ('popsg','MV','f6aeaf187aeacdac92c4fd5349fa19ed',null,'non_property'),
    ('popsg','NB','0ecf46d09da890316a340212420e25dc','W2','alias'),
    ('popsg','NB','101de5cc2cd6fbf94f1aff5d84c8ff89','SH','alias'),
    ('popsg','NB','1ceaf807480447cf9e18e2976cc41829','HB','exact'),
    ('popsg','NB','20553f846a233b615a72475f1e76716f','HH','exact'),
    ('popsg','NB','23727b32c9a1318dbe22ec0915980232','SF','alias'),
    ('popsg','NB','2850159d4829f436f5feff78542cca56','BTF','alias'),
    ('popsg','NB','2e82bacd3c8c6d00b1a5a0a75485cab5',null,'non_property'),
    ('popsg','NB','397ad0b03ee739800668d85cd4a872ae','W1','alias'),
    ('popsg','NB','458d704fd2c7abf9d6c9ab7aa4199880',null,'non_property'),
    ('popsg','NB','5c85ec7f25fec88e91364b33c658dd1a','JD','alias'),
    ('popsg','NB','655137836461e1b9e125af77a75f2960','FC','alias'),
    ('popsg','NB','67fc6eea670e365520385bbb83ad295b','HN','exact'),
    ('popsg','NB','684c58d83c2ca817bfb146354b4b4dd1','MY','exact'),
    ('popsg','NB','7276c55829bfd05863ac38792336b01f','JD','exact'),
    ('popsg','NB','75197699d4c14358cebedc3d44acceee','CK','link_only'),
    ('popsg','NB','7af7fdcb9049693445d4c75457105577','FD','exact'),
    ('popsg','NB','7ebd756353b997322b6c5ca6cf57378b','WA','alias'),
    ('popsg','NB','85453f556a0006bb56454dfed0498b3c','TR','alias'),
    ('popsg','NB','8f6e6a43ad28f35e274cd7eef83327eb','JR','alias'),
    ('popsg','NB','95f9c3a7e92068151cfc46b8c39ff9e5','JW','exact'),
    ('popsg','NB','978f1fba4de99e844017d4155304ada7',null,'non_property'),
    ('popsg','NB','97f7a04b8a2afb3c87d24bca0a0ba46f','CE','alias'),
    ('popsg','NB','98b446409cad623c262722c412db79eb','HD','exact'),
    ('popsg','NB','a47904436eb6b0f78c281c44dba211a7','KP','alias'),
    ('popsg','NB','a4b7707893bd0169cc863c3bbef96d99','BK','alias'),
    ('popsg','NB','b05a50ae53ef007da626c8aaa39af8d9','ET','link_only'),
    ('popsg','NB','b73b7f2b055f2575eb1260293cf13ac4',null,'non_property'),
    ('popsg','NB','d17f9ccdc57a6ad352460ef119333267','G5','alias'),
    ('popsg','NB','d288e8ec343c86d039d5843cbdbf9933','MN','exact'),
    ('popsg','NB','df6d305236a13be7f3529fed483a6f4f','DZ','exact'),
    ('popsg','NB','e5ffeb693575ebd6d685f22e8add651a','SZ','alias'),
    ('popsg','NB','eaa19e8b27b425e3536bf5c1b0e5f10e','GD','exact'),
    ('popsg','NB','eceb5470b9e090960ffbd128e7ba3aeb','CG','alias'),
    ('popsg','NB','f4cedecd5ec17bba318fcac881e1ba8d','HG','exact'),
    ('popsg','NB','f93cee86a358492cb788e097496372d6','FF','alias'),
    ('popsg','PN','0270cd38a524f18905aa8569fbfcdbe9',null,'non_property'),
    ('popsg','PN','4693d0c8a34081f4b6724b9ba37ff2fc',null,'non_property'),
    ('popsg','PN','b8127290b348a8114561f1bf468f1f7f',null,'non_property'),
    ('popsg','PN','f311d5bf24c5208aa57c6634fec6f605',null,'non_property'),
    ('popsg','SE','fd3e6525ed6141e0402c2fbf3c6b6260',null,'non_property'),
    ('popsg','SW','00f98eda2ef3b31f9d76c8cb4b93dfaf',null,'non_property'),
    ('popsg','SW','0380419dd31bc52004f3b9abbb8be1a0','E9','link_only'),
    ('popsg','SW','2819ca5385a92b8cb410aa21169c6365',null,'non_property'),
    ('popsg','SW','2e6498294b6371e44f8855cc70ee73c8',null,'non_property'),
    ('popsg','SW','35cbc610386a85069405e0ce0eb64a2a','RJ','link_only'),
    ('popsg','SW','7d4aaa8f3c8a7e500c17d6a2303ab552',null,'non_property'),
    ('popsg','SW','96389810830291c095d816e443dd87d6',null,'non_property'),
    ('popsg','SW','a856651ca092c2bd39214d01fbab0206','PH','link_only'),
    ('popsg','SW','a8c7c08d22df62442bdecb788f68db65','EM','link_only'),
    ('popsg','SW','a8e4d6ceaf44370c39a886919cb665aa','VS','link_only'),
    ('popsg','SW','b624e1ede9e8d5ab421256449a57e099','SW','link_only'),
    ('popsg','SW','bad718ce9596c912dc886895e3e6ddaa',null,'non_property'),
    ('popsg','SW','c11440ff42f6caaf95d4545e8525b579',null,'non_property'),
    ('popsg','SW','c94a0e79af5bc23ad96f612df398f9cf',null,'non_property'),
    ('popsg','VM','04daf5f80f7cd15fa52052eafb6c37c8',null,'non_property'),
    ('popsg','VM','063723f03ee5548ceade7be2a83b64f3','TV','exact'),
    ('popsg','VM','0762b84a101d41039d7ed215e846fec0','CU','exact'),
    ('popsg','VM','13488333116a229cd2c2443f0467cf34','AT','alias'),
    ('popsg','VM','146833a00e5608bff022a7e799fa3242','HDS','exact'),
    ('popsg','VM','1e1bdf199562d026bbcb8f0ea774e525','YS','exact'),
    ('popsg','VM','31d1caa80027e2d158be80089f2fb999','WND','alias'),
    ('popsg','VM','345a938e21c0b42a9481cb89961272a8','GE','alias'),
    ('popsg','VM','4245e2ee152aca1b60be063b55573c34','FE','alias'),
    ('popsg','VM','4c667ccc8f84d1cd53fb3d6138c27ea2','MG1','alias'),
    ('popsg','VM','4d5c1ba04a8eef6f406a7ec3a0d4b2c0','ZM','exact'),
    ('popsg','VM','531fa5ced07c1672e8ba2e84cd457f6b','MGM','exact'),
    ('popsg','VM','72c6fc1e2cfdc363015b8559fb93e7b3','CHR','exact'),
    ('popsg','VM','9ce5f560227697ee5ed71dd8832f199c','AM1','alias'),
    ('popsg','VM','a05a1ac226d3e5c4f35a893b11885fe0','TU','exact'),
    ('popsg','VM','c20835be833e48c0336c20ed7f586dc9','GRE','exact'),
    ('popsg','VM','d1a8252334a474136fd18da2345d5c6e','FG','alias'),
    ('popsg','VM','dbdc084c9123eebb21e1648d05d6bac4','SB','alias'),
    ('popsg','VM','ddc9b684fd967fc7ff00b11133471528','FB','exact'),
    ('popsg','VM','e8b37dfdf237ef2c035ecbdfa09fd376','GH','exact'),
    ('popsg','VM','f11d4522aeb45c7960d013a754f2f177','NT','alias'),
    ('popsg','VM','f3d2661fb0ce9e79075c2bdb7c567c7d','BB','alias'),
    ('popsg','VM','f662b7143c30a1bdb870515898cde3d4','BH','alias'),
    ('popsg','WB','0310f397f99017ef363064a44db412be','WW','alias'),
    ('popsg','WB','04bc7fa942f5b1baa7f2643851ae06c8','G0','alias'),
    ('popsg','WB','067294c55881dd604ec6754fc9253e38','MB','alias'),
    ('popsg','WB','06ff3a4ed4db4700c45ed829054f4068','FS','alias'),
    ('popsg','WB','12ca96c1d5580033f96d176c2e8619b1','GN','alias'),
    ('popsg','WB','1e6bf6f3e5d82d10f56c63491073aa84','SN','alias'),
    ('popsg','WB','21a82cc73d640ae07932d2f4e6215c6e','FS','alias'),
    ('popsg','WB','2926d1c3a2908926d132f9cc8a40f380','SM','alias'),
    ('popsg','WB','2d5f9927def36904eed82a574466dfb2','SG','alias'),
    ('popsg','WB','2df5c8b03164b71af409804e29399d6f','FN','alias'),
    ('popsg','WB','328e29217486d99a44a3eace3d807c99','BJ','alias'),
    ('popsg','WB','37ffccca0417b07e1182270698f851b4','GS','alias'),
    ('popsg','WB','3b001dcadab735ac38e94a41145dc491','LT','alias'),
    ('popsg','WB','3f996b1376e3595c1f7e85f365b6d5c6','TL','alias'),
    ('popsg','WB','47bb183aaebc034544a4a9d9d71a5b30','GGS','alias'),
    ('popsg','WB','4ad220e1d55b1b94f78d39533680c9f6','RK','alias'),
    ('popsg','WB','5f12dba847d79db023f9a5f19f566941','PW','alias'),
    ('popsg','WB','68592f63833b5130f2e932062a68f3e8','BM','alias'),
    ('popsg','WB','7d16ce8ef33496f70bac2587ffe6e6ba','GN1','alias'),
    ('popsg','WB','88fecf72561de4042265336615dd1595','WZ','alias'),
    ('popsg','WB','8fc02f83c651197a539eb87715dd9ff8','GT','alias'),
    ('popsg','WB','905cd5a8d2edfcd68c131c9fe8ad0211','WT','alias'),
    ('popsg','WB','960827d4f92f12258adbf22b4f04d4c5','JG','alias'),
    ('popsg','WB','a918d77b66e983d24787c3a9ffca2fb5','H9','alias'),
    ('popsg','WB','c58c785a6b76cea73139fe4d1aafae43','CD','alias'),
    ('popsg','WB','cb8bd0d09883c5038eee215f27f82d18',null,'non_property'),
    ('popsg','WB','cbf40b9b5c8cf31a04d096d9e49c261a',null,'non_property'),
    ('popsg','WB','d9051847703ea6361672b8d16ea3c909',null,'non_property'),
    ('popsg','WB','e703b5ea2d6792c1394ec76ae584b974',null,'non_property'),
    ('popsg','WB','f9dc03bf6fed7c2b613f63e6f6ba66dd','AQ','alias');

  create temporary table pg_temp.lm (h text, lic text) on commit drop;
  insert into pg_temp.lm values
    ('e0ce32520b0b715433d53fa0050dd925','AA'),
    ('66f68a494efcd9ccf14a7815b4e63b57','DAB'),
    ('36732dd794c4fcdc6ca6e43ed5a3941d','DCV'),
    ('faddab618fc794c8714920d2cc9e9b73','CC'),
    ('f240a4a08ef4d49a9b643168779d8491','DY'),
    ('80ca06abfa1a5104af9a770f485dad07','DFD'),
    ('5106b150c5915290c74ce0aa7e8404e6','DGM'),
    ('ea22aec1141c86084dde228bd5311336','MV'),
    ('bcac8b181f2e9a18aadb4e8b816dfae8','DMC'),
    ('230c5c9d495e3bf392ef2b8098e51921','NA'),
    ('8c27652d1a10f74b19ac50be6f5ef15c','NB'),
    ('dbdf8ebc0177d1d92de76f60d2c67380','1P'),
    ('4d0ec9644ed328af0eb2fa9cac57090e','VM'),
    ('9ea1fde5066dd7e6689537d420b6fa05','PF'),
    ('6e932d615f16a74d3cfe0c42f30a541d','PN'),
    ('efb26bf0b23d08bbbe33546ea2916d60','SE'),
    ('09a11dd667791d2896e900f6a772e2bd','SM'),
    ('a8c85e6873e28d865eca8abc74457bff','SW'),
    ('e2e3625b8fc8843fe805faf0d9d5cb25','SB'),
    ('010debf9ea6c56b49a954b9290f1f477','SS'),
    ('264adbc91466b88841687f0d4dd73ea7','WB'),
    ('947af30fc5fd1aaf1e0d8899d5d5baee','WW');

  -- Resolved map rows: licensor id + (for property kinds) the active coded property.
  create temporary table pg_temp.mr on commit drop as
  select m.scope, m.k, m.kind, l.id as licensor_id, l.code as lic, p.id as property_id
    from pg_temp.m m
    join core.licensor l on l.code = m.lic
    left join core.property p
      on p.licensor_id = l.id and p.code = m.pcode and p.status = 'active' and m.pcode is not null;
  -- A property kind whose target is missing is dropped rather than guessed.
  delete from pg_temp.mr where kind <> 'non_property' and property_id is null;

  -- One pass over the PopSG files: distinct folder triples with file counts.
  create temporary table pg_temp.sgf on commit drop as
  select f.licensor_name, f.property_folder, f.style_guide_folder, count(*)::integer as n, true as is_active
    from public.style_guide_files f
   where f.is_active
   group by 1, 2, 3;

  -- PopSG licensor names -> licensor.
  create temporary table pg_temp.pl on commit drop as
  select distinct f.licensor_name, l.id as licensor_id, l.code as lic
    from pg_temp.sgf f
    join pg_temp.lm on lm.h = md5(lower(btrim(f.licensor_name)))
    join core.licensor l on l.code = lm.lic and l.status = 'active'
   where f.is_active;

  -- 1. Licensor aliases.
  insert into core.licensor_alias
    (licensor_id, alias, approval_status, approved_by, approved_at, approval_evidence, source_system, evidence_notes)
  select distinct on (core.normalize_popsg_property_observation(pl.licensor_name))
         pl.licensor_id, btrim(pl.licensor_name), 'owner_approved', v_actor, now(),
         v_issue || ' (owner ruling 2026-09-28: AI performs every manual step)', 'popsg_folder',
         'PopSG top-level styleguides folder name'
    from pg_temp.pl pl
   where not exists (select 1 from core.licensor x
                      where core.normalize_popsg_property_observation(x.name) = core.normalize_popsg_property_observation(pl.licensor_name)
                         or core.normalize_popsg_property_observation(coalesce(x.code, '')) = core.normalize_popsg_property_observation(pl.licensor_name))
     and not exists (select 1 from core.licensor_alias a
                      where a.normalized_alias = core.normalize_popsg_property_observation(pl.licensor_name))
   order by core.normalize_popsg_property_observation(pl.licensor_name), pl.licensor_name;

  -- PopSG folder observations (property folders, and guide folders under a non-property
  -- bucket such as the DC umbrella) keyed for the map.
  create temporary table pg_temp.pf on commit drop as
  select pl.licensor_id, pl.lic, f.property_folder as raw, sum(f.n)::integer as files,
         md5(pl.lic || '|' || core.normalize_popsg_property_observation(f.property_folder)) as k
    from pg_temp.sgf f
    join pg_temp.pl pl on pl.licensor_name = f.licensor_name
   where f.is_active and nullif(btrim(f.property_folder), '') is not null
     and core.normalize_popsg_property_observation(f.property_folder) <> ''
   group by 1, 2, 3;

  -- 2. Active PopSG folder decisions.
  create temporary table pg_temp.dec on commit drop as
  select distinct on (pf.licensor_id, core.normalize_popsg_property_observation(pf.raw))
         pf.licensor_id, pf.raw, pf.files, mr.property_id,
         case mr.kind when 'exact' then 'exact_existing' when 'classics_cp' then 'classics_cp'
                      when 'non_property' then 'non_property' else 'alias_existing' end as disposition
    from pg_temp.pf pf
    join pg_temp.mr mr on mr.scope = 'popsg' and mr.k = pf.k and mr.licensor_id = pf.licensor_id
   order by pf.licensor_id, core.normalize_popsg_property_observation(pf.raw), pf.files desc;

  select encode(extensions.digest(coalesce(string_agg(d.licensor_id::text || '|' || d.raw || '|' || d.disposition || '|' || coalesce(d.property_id::text, ''),
                                                      E'\n' order by d.licensor_id, d.raw), ''), 'sha256'), 'hex')
    into v_sha from pg_temp.dec d;

  insert into dam.popsg_property_resolution
    (licensor_id, raw_observed_value, disposition, property_id, occurrence_count,
     evidence_batch_id, evidence_batch_sha256, review_notes, decision_state,
     proposed_by, activated_by, activated_at)
  select d.licensor_id, d.raw, d.disposition, case when d.disposition = 'non_property' then null else d.property_id end,
         d.files, v_batch, v_sha, v_issue || ' folder map (private mapping, keyed by md5)', 'active',
         v_actor, v_actor, now()
    from pg_temp.dec d
   where not exists (select 1 from dam.popsg_property_resolution r
                      where r.licensor_id = d.licensor_id and r.decision_state = 'active'
                        and r.normalized_observed_value = core.normalize_popsg_property_observation(d.raw));

  -- Portal property labels keyed for the map.
  create temporary table pg_temp.portal_label on commit drop as
  select 'nbcu'::text as scope, l.id as licensor_id, 'NB'::text as lic, btrim(n.property_label) as raw
    from plm.nbcu_style_guide_property n join core.licensor l on l.code = 'NB'
   where nullif(btrim(n.property_label), '') is not null
  union
  select 'pmt', l.id, 'VM', btrim(pp.property_name)
    from plm.pmt_property pp join core.licensor l on l.code = 'VM'
   where nullif(btrim(pp.property_name), '') is not null;

  -- 3. Property aliases (alias kind only), deduplicated per licensor + normalized form.
  insert into core.property_alias
    (property_id, licensor_id, alias, source_system, evidence_notes, cross_app_certified, approved_by, approved_at)
  select distinct on (c.licensor_id, core.normalize_popsg_property_observation(c.raw))
         c.property_id, c.licensor_id, c.raw, c.source_system,
         v_issue || ' (owner ruling 2026-09-28: AI performs every manual step)', true, v_actor, now()
    from (
      select mr.property_id, mr.licensor_id, pf.raw, 'popsg_folder'::text as source_system, pf.files as w
        from pg_temp.pf pf join pg_temp.mr mr on mr.scope = 'popsg' and mr.k = pf.k and mr.kind = 'alias'
      union all
      select mr.property_id, mr.licensor_id, f.style_guide_folder, 'popsg_folder', 1
        from (select distinct licensor_name, style_guide_folder, is_active from pg_temp.sgf) f
        join pg_temp.pl pl on pl.licensor_name = f.licensor_name
        join pg_temp.mr mr on mr.scope = 'popsg' and mr.kind = 'alias' and mr.licensor_id = pl.licensor_id
         and mr.k = md5(pl.lic || '|' || core.normalize_popsg_property_observation(f.style_guide_folder))
       where f.is_active and nullif(btrim(f.style_guide_folder), '') is not null
      union all
      select mr.property_id, mr.licensor_id, pl2.raw,
             case pl2.scope when 'nbcu' then 'nbcu_creative_asset_factory' else 'paramount_creative_library' end, 1
        from pg_temp.portal_label pl2
        join pg_temp.mr mr on mr.scope = pl2.scope and mr.kind = 'alias'
         and mr.k = md5(pl2.lic || '|' || core.normalize_popsg_property_observation(pl2.raw))
    ) c
    join core.property p on p.id = c.property_id
   where core.normalize_popsg_property_observation(c.raw) <> ''
     and core.normalize_popsg_property_observation(c.raw) is distinct from core.normalize_popsg_property_observation(p.name)
     and core.normalize_popsg_property_observation(c.raw) is distinct from core.normalize_popsg_property_observation(coalesce(p.code, ''))
     -- never let an alias read as a different property's own name
     and not exists (select 1 from core.property o
                      where o.licensor_id = c.licensor_id and o.id <> c.property_id
                        and core.normalize_popsg_property_observation(o.name) = core.normalize_popsg_property_observation(c.raw))
     and not exists (select 1 from core.property_alias a
                      where a.licensor_id = c.licensor_id
                        and a.normalized_alias = core.normalize_popsg_property_observation(c.raw))
   order by c.licensor_id, core.normalize_popsg_property_observation(c.raw), c.w desc, c.raw;

  create temporary table pg_temp.pn on commit drop as
  select p.id, p.licensor_id, core.normalize_popsg_property_observation(p.name) as nname
    from core.property p where p.status = 'active';
  create index on pg_temp.pn (licensor_id, nname);

  -- Label -> property resolver used for guide links: keyed map, else exact normalized
  -- name equality with exactly one active property of the same licensor.
  create temporary table pg_temp.res on commit drop as
  select x.scope, x.licensor_id, x.raw,
         coalesce(mr.property_id, ex.property_id) as property_id,
         (mr.kind = 'non_property') as is_bucket
    from (select y.*, core.normalize_popsg_property_observation(y.raw) as nraw from (select 'popsg'::text as scope, licensor_id, lic, raw from pg_temp.pf
          union select 'popsg', pl.licensor_id, pl.lic, f.style_guide_folder
                  from pg_temp.sgf f join pg_temp.pl pl on pl.licensor_name = f.licensor_name
                 where f.is_active and nullif(btrim(f.style_guide_folder), '') is not null
          union select scope, licensor_id, lic, raw from pg_temp.portal_label) y) x
    left join pg_temp.mr mr
      on mr.scope = x.scope and mr.licensor_id = x.licensor_id
     and mr.k = md5(x.lic || '|' || x.nraw)
    left join lateral (
      select min(p.id::text)::uuid as property_id from pg_temp.pn p
       where p.licensor_id = x.licensor_id and p.nname = x.nraw
      having count(*) = 1) ex on true;
  create index on pg_temp.res (scope, licensor_id, raw);

  -- 4. Style guides. All candidates first, then names made unique per licensor.
  create temporary table pg_temp.sg (
    licensor_id uuid, code text, label text, source text, property_id uuid, files integer, meta jsonb) on commit drop;

  -- 4a. PopSG folder triples.
  insert into pg_temp.sg
  select t.licensor_id,
         'popsg:' || md5(t.licensor_name || '/' || t.property_folder || '/' || t.style_guide_folder),
         btrim(t.property_folder) || ' / ' || btrim(t.style_guide_folder), 'popsg_folder',
         coalesce(rp.property_id, case when rp.is_bucket then rg.property_id end),
         t.files,
         jsonb_build_object('source', 'popsg_folder', 'licensor_folder', t.licensor_name,
                            'property_folder', t.property_folder, 'style_guide_folder', t.style_guide_folder,
                            'file_count', t.files, 'loaded_by', v_actor, 'issue', v_issue)
    from (select pl.licensor_id, f.licensor_name, f.property_folder, f.style_guide_folder, sum(f.n)::integer as files
            from pg_temp.sgf f join pg_temp.pl pl on pl.licensor_name = f.licensor_name
           where f.is_active and nullif(btrim(f.property_folder), '') is not null
             and nullif(btrim(f.style_guide_folder), '') is not null
           group by 1, 2, 3, 4) t
    left join pg_temp.res rp on rp.scope = 'popsg' and rp.licensor_id = t.licensor_id and rp.raw = t.property_folder
    left join pg_temp.res rg on rg.scope = 'popsg' and rg.licensor_id = t.licensor_id and rg.raw = t.style_guide_folder;

  -- 4b. NBCU guides (newest capture per guide key).
  insert into pg_temp.sg
  select l.id, 'nbcu_creative_asset_factory:' || g.style_guide_key, btrim(g.style_guide_label),
         'nbcu_creative_asset_factory', null, null,
         jsonb_build_object('source', 'plm.nbcu_style_guide', 'source_id', g.style_guide_source_id,
                            'folder_path', g.folder_path, 'capture_id', g.capture_id, 'loaded_by', v_actor, 'issue', v_issue)
    from (select distinct on (style_guide_key) * from plm.nbcu_style_guide
           where nullif(btrim(style_guide_label), '') is not null
           order by style_guide_key, source_captured_at desc nulls last) g
    join core.licensor l on l.code = 'NB';

  -- 4c. Paramount collections.
  insert into pg_temp.sg
  select l.id, 'paramount_creative_library:' || c.collection_source_id, btrim(c.collection_name),
         'paramount_creative_library', null, null,
         jsonb_build_object('source', 'plm.pmt_collection', 'capture_id', c.capture_id, 'loaded_by', v_actor, 'issue', v_issue)
    from (select distinct on (collection_source_id) * from plm.pmt_collection
           where nullif(btrim(collection_name), '') is not null
           order by collection_source_id, imported_at desc nulls last) c
    join core.licensor l on l.code = 'VM';

  -- 4d. Sesame, Peanuts, WWE, Sega, WildBrain guides.
  insert into pg_temp.sg
  select l.id, 'sesame:' || s.value_key, btrim(s.value_label), 'sesame', null, null,
         jsonb_build_object('source', 'plm.sesame_style_guide', 'guide_family', s.guide_family, 'asset_count', s.asset_count,
                            'capture_id', s.capture_id, 'loaded_by', v_actor, 'issue', v_issue)
    from (select distinct on (value_key) * from plm.sesame_style_guide
           where nullif(btrim(value_label), '') is not null order by value_key, capture_id) s
    join core.licensor l on l.code = 'SM';
  insert into pg_temp.sg
  select l.id, 'peanuts:' || s.value_key, btrim(s.value_label), 'peanuts', null, null,
         jsonb_build_object('source', 'plm.peanuts_style_guide', 'asset_count', s.asset_count,
                            'capture_id', s.capture_id, 'loaded_by', v_actor, 'issue', v_issue)
    from (select distinct on (value_key) * from plm.peanuts_style_guide
           where nullif(btrim(value_label), '') is not null order by value_key, capture_id) s
    join core.licensor l on l.code = 'PN';
  insert into pg_temp.sg
  select l.id, 'wwe:' || s.guideline_source_id, btrim(s.guideline_label), 'wwe', null, null,
         jsonb_build_object('source', 'plm.wwe_style_guide', 'page_count', s.page_count,
                            'capture_id', s.capture_id, 'loaded_by', v_actor, 'issue', v_issue)
    from (select distinct on (guideline_source_id) * from plm.wwe_style_guide
           where nullif(btrim(guideline_label), '') is not null order by guideline_source_id, capture_id) s
    join core.licensor l on l.code = 'WW';
  insert into pg_temp.sg
  select l.id, 'sega:' || s.catalog_source_id, btrim(s.candidate_label), 'sega', null, null,
         jsonb_build_object('source', 'plm.sega_style_guide_candidate', 'evidence_type', s.evidence_type,
                            'capture_id', s.capture_id, 'loaded_by', v_actor, 'issue', v_issue)
    from (select distinct on (catalog_source_id) * from plm.sega_style_guide_candidate
           where nullif(btrim(candidate_label), '') is not null order by catalog_source_id, capture_id) s
    join core.licensor l on l.code = 'SE';
  insert into pg_temp.sg
  select l.id, 'wildbrain:' || s.guide_key, btrim(s.guide_label), 'wildbrain', null, null,
         jsonb_build_object('source', 'plm.wildbrain_guide', 'relationship_truth', s.relationship_truth,
                            'capture_id', s.capture_id, 'loaded_by', v_actor, 'issue', v_issue)
    from (select distinct on (guide_key) * from plm.wildbrain_guide
           where nullif(btrim(guide_label), '') is not null order by guide_key, capture_id) s
    join core.licensor l on l.code = 'SS';

  insert into core.style_guide (licensor_id, property_id, name, code, status, metadata)
  select q.licensor_id, q.property_id,
         case when q.dup > 1 or exists (select 1 from core.style_guide e where e.licensor_id = q.licensor_id and e.name = q.label)
              then q.label || ' [' || left(md5(q.code), 8) || ']' else q.label end,
         q.code, 'active', q.meta
    from (select sg.*, count(*) over (partition by sg.licensor_id, sg.label) as dup
            from (select distinct on (licensor_id, code) * from pg_temp.sg order by licensor_id, code) sg) q
   where not exists (select 1 from core.style_guide e where e.licensor_id = q.licensor_id and e.code = q.code);

  -- 5. Guide -> property support edges.
  create temporary table pg_temp.edge on commit drop as
  -- PopSG folder placement: POP's own filing, so inferred, weighted by file count.
  select g.id as style_guide_id, sg.property_id, sg.licensor_id, 'popsg_folder'::text as source_system,
         sg.code as source_id, 'public.style_guide_files'::text as source_evidence,
         'inferred'::core.relationship_evidence_kind as kind, coalesce(sg.files, 0) as obs, null::numeric as conf
    from pg_temp.sg sg
    join core.style_guide g on g.licensor_id = sg.licensor_id and g.code = sg.code
   where sg.source = 'popsg_folder' and sg.property_id is not null
  union all
  -- NBCU: the portal publishes property metadata on each guide's assets.
  select distinct g.id, r.property_id, g.licensor_id, 'nbcu_creative_asset_factory',
         n.style_guide_key || ':' || n.property_key, 'plm.nbcu_style_guide_property',
         'direct_source_assertion'::core.relationship_evidence_kind, 0, null::numeric
    from plm.nbcu_style_guide_property n
    join core.licensor l on l.code = 'NB'
    join core.style_guide g on g.licensor_id = l.id and g.code = 'nbcu_creative_asset_factory:' || n.style_guide_key
    join pg_temp.res r on r.scope = 'nbcu' and r.licensor_id = l.id and r.raw = btrim(n.property_label)
   where r.property_id is not null
  union all
  -- Paramount: explicit property -> collection pairs.
  select distinct g.id, r.property_id, g.licensor_id, 'paramount_creative_library',
         pc.property_source_id || ':' || pc.collection_source_id, 'plm.pmt_property_collection',
         'direct_source_assertion'::core.relationship_evidence_kind, 0, null::numeric
    from plm.pmt_property_collection pc
    join plm.pmt_property pp on pp.property_source_id = pc.property_source_id and pp.capture_id = pc.capture_id
    join core.licensor l on l.code = 'VM'
    join core.style_guide g on g.licensor_id = l.id and g.code = 'paramount_creative_library:' || pc.collection_source_id
    join pg_temp.res r on r.scope = 'pmt' and r.licensor_id = l.id and r.raw = btrim(pp.property_name)
   where r.property_id is not null
  union all
  -- WWE and Sega: the loaders' own inference rules.
  select distinct g.id, p.id, g.licensor_id, 'wwe', w.guideline_source_id || ':' || w.property_source_id,
         'plm.wwe_style_guide_property_inferred', 'inferred'::core.relationship_evidence_kind, 1, w.confidence
    from plm.wwe_style_guide_property_inferred w
    join (select distinct property_source_id, property_label from plm.wwe_property) wp on wp.property_source_id = w.property_source_id
    join core.licensor l on l.code = 'WW'
    join core.style_guide g on g.licensor_id = l.id and g.code = 'wwe:' || w.guideline_source_id
    join core.property p on p.licensor_id = l.id and p.status = 'active'
     and core.normalize_popsg_property_observation(p.name) = core.normalize_popsg_property_observation(wp.property_label)
  union all
  select distinct g.id, p.id, g.licensor_id, 'sega', s.catalog_source_id || ':' || s.property_source_id,
         'plm.sega_style_guide_property_inferred', 'inferred'::core.relationship_evidence_kind, 1, s.confidence
    from plm.sega_style_guide_property_inferred s
    join plm.sega_property sp on sp.property_source_id = s.property_source_id and sp.capture_id = s.capture_id
    join core.licensor l on l.code = 'SE'
    join core.style_guide g on g.licensor_id = l.id and g.code = 'sega:' || s.catalog_source_id
    join core.property p on p.licensor_id = l.id and p.status = 'active'
     and core.normalize_popsg_property_observation(p.name) = core.normalize_popsg_property_observation(sp.property_label);

  insert into core.property_style_guide_source_edge
    (property_id, style_guide_id, licensor_id, source_system, source_id, source_evidence, evidence_kind,
     observation_count, confidence, is_current, metadata, created_by, updated_by)
  select distinct on (e.property_id, e.style_guide_id, e.licensor_id, e.source_system, e.kind)
         e.property_id, e.style_guide_id, e.licensor_id, e.source_system, e.source_id, e.source_evidence, e.kind,
         case when e.kind = 'direct_source_assertion' then 0 else e.obs end,
         case when e.kind = 'direct_source_assertion' then null else least(greatest(e.conf, 0), 1) end,
         true, jsonb_build_object('loaded_by', v_actor, 'issue', v_issue), v_actor, v_actor
    from pg_temp.edge e
   where not exists (select 1 from core.property_style_guide_source_edge x
                      where x.property_id = e.property_id and x.style_guide_id = e.style_guide_id
                        and x.licensor_id = e.licensor_id and x.source_system = e.source_system
                        and x.evidence_kind = e.kind and x.is_current)
   order by e.property_id, e.style_guide_id, e.licensor_id, e.source_system, e.kind, e.source_id;

  -- Canonical pair only where a current direct assertion supports it.
  insert into core.property_style_guide (property_id, style_guide_id, is_current)
  select distinct x.property_id, x.style_guide_id, true
    from core.property_style_guide_source_edge x
   where x.is_current and x.evidence_kind = 'direct_source_assertion'
     and (x.metadata ->> 'issue') = v_issue
  on conflict (property_id, style_guide_id) do nothing;

  -- A portal guide with exactly one current supported property carries it directly.
  update core.style_guide g
     set property_id = s.property_id
    from (select style_guide_id, min(property_id::text)::uuid as property_id
            from core.property_style_guide_source_edge
           where is_current and (metadata ->> 'issue') = v_issue
           group by 1 having count(distinct property_id) = 1) s
   where g.id = s.style_guide_id and g.property_id is null;

  -- Self-checks. Where the PopSG catalogue is present (production), the keyed map must
  -- actually resolve: this catches any drift between the private key generator and
  -- core.normalize_popsg_property_observation.
  select coalesce(sum(n), 0) into v_popsg from pg_temp.sgf;
  if v_popsg > 100000 then
    select count(*) filter (where exists (select 1 from pg_temp.pf pf where pf.k = m.k)
                               or exists (select 1 from pg_temp.res r join pg_temp.pl pl on pl.licensor_id = r.licensor_id
                                           where r.scope = 'popsg'
                                             and md5(pl.lic || '|' || core.normalize_popsg_property_observation(r.raw)) = m.k)), count(*)
      into v_hit, v_total from pg_temp.m m where m.scope = 'popsg';
    if v_hit < v_total * 0.75 then
      raise exception '#7216: only % of % PopSG folder keys resolved; key generator drifted', v_hit, v_total;
    end if;
    select count(*) into v_n from core.style_guide where code like 'popsg:%';
    if v_n < 1000 then
      raise exception '#7216: expected at least 1000 PopSG style guides, found %', v_n;
    end if;
  end if;

  select count(*) into v_n from core.property_style_guide g
   where not exists (select 1 from core.property_style_guide_source_edge x
                      where x.property_id = g.property_id and x.style_guide_id = g.style_guide_id
                        and x.is_current and x.evidence_kind = 'direct_source_assertion');
  if v_n <> 0 then raise exception '#7216: % canonical guide links lack direct support', v_n; end if;

  raise notice '#7216 popsg_keys_resolved=%/% style_guides=% edges=% canonical=% property_aliases=% licensor_aliases=% decisions=%',
    v_hit, v_total,
    (select count(*) from core.style_guide where metadata ->> 'issue' = v_issue),
    (select count(*) from core.property_style_guide_source_edge where metadata ->> 'issue' = v_issue),
    (select count(*) from core.property_style_guide),
    (select count(*) from core.property_alias where approved_by = v_actor),
    (select count(*) from core.licensor_alias where approved_by = v_actor),
    (select count(*) from dam.popsg_property_resolution where evidence_batch_id = v_batch);
end
$catalog$;
