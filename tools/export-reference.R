args <- commandArgs(trailingOnly=TRUE)
if (!length(args)) stop("Usage: Rscript tools/export-reference.R <reference-project-directory>")
root <- args[1]
source(file.path(root,"R/init.R"),encoding="UTF-8")
lab_init(root)
p <- jsonlite::read_json(file.path(root,"presets/planets.json"))
c <- jsonlite::read_json(file.path(root,"presets/same-seed.json"))
x <- c(p,c[-1L],list("Terra survey"=modifyList(p$Terra,
  list(camera=c(-1.68,.56,2.77),azimuth=41,sunAltitude=29))))
result <- lapply(names(x),function(name){
  p <- settings(x[[name]])
  frame <- planet_frame(p,8L,3L)
  fields <- static_layers(frame$mesh$xyz,p)
  list(name=name,params=p,data=frame$data,faces=frame$mesh$faces-1L,
       continent=fields$continent,base=fields$base,massif=fields$massif,coverage=frame$info$coverage)
})
coords <- rbind(c(.11,-.27,.39),c(-1.61,.71,.13))
states <- lapply(c(3L,4L,6L,8L,10L,12L,16L),function(d){
  p <- settings(p$Terra)
  p$dimension <- d
  p$loop <- d>=6L
  list(d=d,params=p,input=coords,expected=packed_points(coords,p,advect=TRUE))
})
jsonlite::write_json(list(source=as.character(packageVersion("factorizednoise")),
  grid=8L,planets=result,coordinates=states),"reference/fixtures/planet-v1.json",digits=17,auto_unbox=TRUE)
dir.create("reference/screenshots",showWarnings=FALSE)
visual <- lapply(seq_along(x),function(i){
  label <- tolower(gsub(" ","-",names(x)[i]))
  if(!file.copy(file.path(root,"exports/screenshots",paste0(label,".png")),
      "reference/screenshots",overwrite=TRUE))stop("Missing screenshot: ",label)
  list(name=label,params=settings(x[[i]]),n=112L,w=if(i==1L)2560L else 1920L,h=if(i==1L)1440L else 1080L)
})
jsonlite::write_json(visual,"reference/fixtures/visual-cases.json",auto_unbox=TRUE,digits=17)
